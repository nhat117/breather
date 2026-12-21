// Claude Code usage from local session logs (~/.claude/projects/**/*.jsonl).
// This reads only token counts and model names. It never reads credentials
// or calls a provider API. Costs are estimates from the public LiteLLM price list.
import { app, net } from 'electron'
import { createReadStream, readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { homedir } from 'node:os'
import { join } from 'node:path'

export interface ModelUsage {
  model: string
  input: number
  output: number
  cacheWrite: number
  cacheRead: number
  costUsd: number | null
}

export interface UsageSummary {
  today: ModelUsage[]
  last5h: { tokens: number; costUsd: number | null }
  last7d: { tokens: number; costUsd: number | null }
  daily: { day: string; costUsd: number; tokens: number }[]
  scannedFiles: number
  updatedAt: number
}

type Price = { in: number; out: number; cw: number; cr: number }

const PRICES_URL =
  'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json'
let prices: Record<string, Price> | null = null

async function loadPrices(): Promise<Record<string, Price>> {
  if (prices) return prices
  const cache = join(app.getPath('userData'), 'prices.json')
  try {
    if (Date.now() - statSync(cache).mtimeMs < 24 * 3600_000) {
      prices = JSON.parse(readFileSync(cache, 'utf8'))
      return prices!
    }
  } catch { /* no cache yet */ }
  try {
    const res = await net.fetch(PRICES_URL)
    const raw = (await res.json()) as Record<string, Record<string, number>>
    const out: Record<string, Price> = {}
    for (const [k, v] of Object.entries(raw)) {
      if (!k.includes('claude') || typeof v.input_cost_per_token !== 'number') continue
      const key = k.split('/').pop()!
      out[key] = {
        in: v.input_cost_per_token,
        out: v.output_cost_per_token ?? 0,
        cw: v.cache_creation_input_token_cost ?? v.input_cost_per_token * 1.25,
        cr: v.cache_read_input_token_cost ?? v.input_cost_per_token * 0.1
      }
    }
    writeFileSync(cache, JSON.stringify(out))
    prices = out
  } catch {
    prices = {}
  }
  return prices
}

function priceFor(model: string, table: Record<string, Price>): Price | null {
  if (table[model]) return table[model]
  // Dated variants, e.g. claude-sonnet-4-5-20250929 → claude-sonnet-4-5
  const key = Object.keys(table)
    .filter((k) => model.startsWith(k))
    .sort((a, b) => b.length - a.length)[0]
  return key ? table[key] : null
}

function* logFiles(root: string, since: number): Generator<string> {
  let dirs: string[] = []
  try { dirs = readdirSync(root) } catch { return }
  for (const d of dirs) {
    const dir = join(root, d)
    let names: string[] = []
    try { names = readdirSync(dir) } catch { continue }
    for (const n of names) {
      if (!n.endsWith('.jsonl')) continue
      const p = join(dir, n)
      try { if (statSync(p).mtimeMs >= since) yield p } catch { /* gone */ }
    }
  }
}

const dayKey = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export async function readClaudeUsage(): Promise<UsageSummary> {
  const table = await loadPrices()
  const now = Date.now()
  const since7d = now - 7 * 24 * 3600_000
  const since5h = now - 5 * 3600_000
  const today = dayKey(now)
  const seen = new Set<string>()
  const byModel = new Map<string, ModelUsage>()
  const daily = new Map<string, { costUsd: number; tokens: number }>()
  let t5 = 0, c5 = 0, t7 = 0, c7 = 0, unknown5 = false, unknown7 = false, files = 0

  for (const file of logFiles(join(homedir(), '.claude', 'projects'), since7d)) {
    files++
    const rl = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity })
    for await (const line of rl) {
      if (!line.includes('"usage"')) continue
      let e: any
      try { e = JSON.parse(line) } catch { continue }
      const u = e?.message?.usage
      const ts = Date.parse(e?.timestamp)
      if (e?.type !== 'assistant' || !u || !(ts >= since7d)) continue
      const id = `${e.message.id}:${e.requestId}`
      if (seen.has(id)) continue
      seen.add(id)

      const model: string = e.message.model ?? 'unknown'
      if (model === '<synthetic>') continue
      const input = u.input_tokens ?? 0, output = u.output_tokens ?? 0
      const cw = u.cache_creation_input_tokens ?? 0, cr = u.cache_read_input_tokens ?? 0
      const tokens = input + output + cw + cr
      const p = priceFor(model, table)
      const cost = p ? input * p.in + output * p.out + cw * p.cw + cr * p.cr : null

      t7 += tokens; c7 += cost ?? 0; if (cost === null) unknown7 = true
      if (ts >= since5h) { t5 += tokens; c5 += cost ?? 0; if (cost === null) unknown5 = true }
      const dk = dayKey(ts)
      const d = daily.get(dk) ?? { costUsd: 0, tokens: 0 }
      d.costUsd += cost ?? 0; d.tokens += tokens
      daily.set(dk, d)
      if (dk === today) {
        const m = byModel.get(model) ?? { model, input: 0, output: 0, cacheWrite: 0, cacheRead: 0, costUsd: 0 }
        m.input += input; m.output += output; m.cacheWrite += cw; m.cacheRead += cr
        m.costUsd = cost === null || m.costUsd === null ? null : m.costUsd + cost
        byModel.set(model, m)
      }
    }
  }

  const days: UsageSummary['daily'] = []
  for (let i = 6; i >= 0; i--) {
    const k = dayKey(now - i * 24 * 3600_000)
    days.push({ day: k, ...(daily.get(k) ?? { costUsd: 0, tokens: 0 }) })
  }
  return {
    today: [...byModel.values()].sort((a, b) => (b.costUsd ?? 0) - (a.costUsd ?? 0)),
    last5h: { tokens: t5, costUsd: unknown5 && c5 === 0 ? null : c5 },
    last7d: { tokens: t7, costUsd: unknown7 && c7 === 0 ? null : c7 },
    daily: days,
    scannedFiles: files,
    updatedAt: now
  }
}
