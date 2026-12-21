import { useEffect, useState } from 'react'
import type { Snapshot } from '../../main/index'
import type { Settings } from '../../main/settings'

export type { Snapshot, Settings }

type Api = {
  getState: () => Promise<Snapshot>
  onState: (cb: (s: Snapshot) => void) => () => void
  action: (a: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>
  setSettings: (patch: Partial<Settings>) => Promise<void>
}

export const api = (window as unknown as { breather: Api }).breather

export function useSnapshot(): Snapshot | null {
  const [s, setS] = useState<Snapshot | null>(null)
  useEffect(() => {
    api.getState().then(setS)
    return api.onState(setS)
  }, [])
  return s
}

export const clock = (sec: number) => {
  const m = Math.floor(sec / 60)
  const s = Math.max(0, sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export const compact = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : `${n}`

export const usd = (n: number | null) => (n === null ? '—' : n < 10 ? `$${n.toFixed(2)}` : `$${Math.round(n)}`)
