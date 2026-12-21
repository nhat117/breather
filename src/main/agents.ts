// Agent session tracking through local hooks.
//
// Each hook runs a tiny bridge script with Electron in Node mode. The bridge
// reads the hook's JSON from stdin and writes a small state file per session
// into <userData>/agents. It never stores prompts or responses and never
// prints to stdout, since Claude Code would add stdout to the conversation.
import { app } from 'electron'
import {
  readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, unlinkSync, copyFileSync, existsSync, chmodSync
} from 'node:fs'
import { homedir } from 'node:os'
import { join, basename } from 'node:path'
import { HOOK_MARKER, addOurHooks, hasOurHooks, stripOurHooks, type ClaudeSettings } from './hooks'

export type AgentState = 'working' | 'needsAttention' | 'idle'

export interface AgentSession {
  client: string
  sessionId: string
  project: string
  state: AgentState
  event: string
  updatedAt: number
}


const BRIDGE_SOURCE = String.raw`'use strict'
// Breather hook bridge. Writes session state only; prompts are never stored.
const fs = require('fs')
const path = require('path')
const [client, dir] = process.argv.slice(2)
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (c) => { input += c })
process.stdin.on('end', () => {
  try {
    const e = JSON.parse(input || '{}')
    const id = String(e.session_id || e.conversation_id || 'unknown').replace(/[^\w.-]/g, '_')
    const ev = e.hook_event_name || ''
    const tool = e.tool_name || ''
    let state = 'working'
    if (ev === 'Notification' || (ev === 'PreToolUse' && (tool === 'AskUserQuestion' || tool === 'ExitPlanMode'))) state = 'needsAttention'
    else if (ev === 'Stop' || ev === 'SessionStart') state = 'idle'
    const file = path.join(dir, client + '-' + id + '.json')
    if (ev === 'SessionEnd') { try { fs.unlinkSync(file) } catch {} ; return }
    fs.mkdirSync(dir, { recursive: true })
    const tmp = file + '.' + process.pid + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify({
      client, sessionId: id, project: path.basename(e.cwd || ''), state, event: ev, updatedAt: Date.now()
    }))
    fs.renameSync(tmp, file)
  } catch {}
})
`

const agentsDir = () => join(app.getPath('userData'), 'agents')
const binDir = () => join(app.getPath('userData'), 'bin')
const claudeSettingsPath = () => join(homedir(), '.claude', 'settings.json')
const fwd = (p: string) => p.replace(/\\/g, '/')

/** Writes the bridge and a platform launcher; returns the launcher path. */
function installBridge(): string {
  mkdirSync(binDir(), { recursive: true })
  const bridge = join(binDir(), 'bridge.cjs')
  writeFileSync(bridge, BRIDGE_SOURCE)
  const exe = process.execPath
  if (process.platform === 'win32') {
    const launcher = join(binDir(), `${HOOK_MARKER}.cmd`)
    writeFileSync(launcher, `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${exe}" "${bridge}" %*\r\n`)
    return launcher
  }
  const launcher = join(binDir(), `${HOOK_MARKER}.sh`)
  writeFileSync(launcher, `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${exe}" "${bridge}" "$@"\n`)
  chmodSync(launcher, 0o755)
  return launcher
}


function readClaudeSettings(): ClaudeSettings {
  const p = claudeSettingsPath()
  if (!existsSync(p)) return {}
  const parsed = JSON.parse(readFileSync(p, 'utf8'))
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Claude Code settings.json is not a JSON object')
  }
  return parsed
}

function writeClaudeSettings(s: ClaudeSettings) {
  const p = claudeSettingsPath()
  mkdirSync(join(homedir(), '.claude'), { recursive: true })
  if (existsSync(p)) copyFileSync(p, `${p}.breather-backup`)
  writeFileSync(p, JSON.stringify(s, null, 2) + '\n')
}

export function isClaudeConnected(): boolean {
  try {
    return hasOurHooks(readClaudeSettings())
  } catch {
    return false
  }
}

/** Adds our hooks to ~/.claude/settings.json, keeping every existing setting. */
export function connectClaude() {
  const launcher = installBridge()
  const command = `"${fwd(launcher)}" claude-code "${fwd(agentsDir())}"`
  writeClaudeSettings(addOurHooks(readClaudeSettings(), command))
}

export function disconnectClaude() {
  writeClaudeSettings(stripOurHooks(readClaudeSettings()))
}

const STALE_MS = 6 * 60 * 60 * 1000
const WORKING_DECAY_MS = 15 * 60 * 1000

/** Reads current sessions and removes files of sessions that went quiet. */
export function readSessions(): AgentSession[] {
  const dir = agentsDir()
  let names: string[] = []
  try {
    names = readdirSync(dir).filter((n) => n.endsWith('.json'))
  } catch {
    return []
  }
  const now = Date.now()
  const out: AgentSession[] = []
  for (const n of names) {
    const p = join(dir, n)
    try {
      if (now - statSync(p).mtimeMs > STALE_MS) {
        unlinkSync(p)
        continue
      }
      const s = JSON.parse(readFileSync(p, 'utf8')) as AgentSession
      // A crashed agent never sends Stop; don't keep the Mac awake for it forever.
      if (s.state === 'working' && now - s.updatedAt > WORKING_DECAY_MS) s.state = 'idle'
      out.push({ ...s, project: s.project || basename(n, '.json') })
    } catch {
      /* file mid-write; next poll picks it up */
    }
  }
  const rank = { needsAttention: 0, working: 1, idle: 2 }
  return out.sort((a, b) => rank[a.state] - rank[b.state] || b.updatedAt - a.updatedAt)
}
