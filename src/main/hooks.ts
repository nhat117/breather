// Pure helpers for merging our hooks into Claude Code's settings object.
export const HOOK_MARKER = 'breather-hook'
export const CLAUDE_EVENTS = [
  'SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Notification', 'Stop', 'SessionEnd'
]

export type HookEntry = { matcher?: string; hooks: { type: string; command: string; timeout?: number }[] }
export type ClaudeSettings = { hooks?: Record<string, HookEntry[]>; [k: string]: unknown }

const ours = (command: unknown) => String(command).includes(HOOK_MARKER)

/** Removes only our hook commands, keeping every other hook and setting. */
export function stripOurHooks(s: ClaudeSettings): ClaudeSettings {
  if (!s.hooks || typeof s.hooks !== 'object') return s
  for (const ev of Object.keys(s.hooks)) {
    const list = s.hooks[ev]
    if (!Array.isArray(list)) continue // leave formats we don't understand untouched
    const entries = list
      .map((e) => (Array.isArray(e?.hooks) ? { ...e, hooks: e.hooks.filter((h) => !ours(h?.command)) } : e))
      .filter((e) => !Array.isArray(e?.hooks) || e.hooks.length > 0)
    if (entries.length) s.hooks[ev] = entries
    else delete s.hooks[ev]
  }
  if (Object.keys(s.hooks).length === 0) delete s.hooks
  return s
}

export function addOurHooks(s: ClaudeSettings, command: string): ClaudeSettings {
  stripOurHooks(s)
  s.hooks ??= {}
  for (const ev of CLAUDE_EVENTS) {
    const existing = Array.isArray(s.hooks[ev]) ? s.hooks[ev] : []
    s.hooks[ev] = [...existing, { matcher: '', hooks: [{ type: 'command', command, timeout: 5 }] }]
  }
  return s
}

export function hasOurHooks(s: ClaudeSettings): boolean {
  return Object.values(s.hooks ?? {}).some(
    (list) => Array.isArray(list) && list.some((e) => e?.hooks?.some?.((h) => ours(h?.command)))
  )
}
