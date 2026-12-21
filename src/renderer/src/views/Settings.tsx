import { useState } from 'react'
import { api, useSnapshot, type Settings } from '../api'

type Rhythm = Settings['rhythm']

export function SettingsView() {
  const s = useSnapshot()
  const [msg, setMsg] = useState<string | null>(null)
  if (!s) return null
  const st = s.settings
  const set = (patch: Partial<Settings>) => api.setSettings(patch)
  const setR = (patch: Partial<Rhythm>) => api.setSettings({ rhythm: { ...st.rhythm, ...patch } })
  const run = async (a: Record<string, unknown>, ok: string) => {
    const r = await api.action(a)
    setMsg(r.ok ? ok : `Could not update: ${r.error}`)
  }

  const num = (label: string, key: keyof Rhythm, unit: string, min: number, max: number) => (
    <label className="field">
      <span>{label}</span>
      <span className="input-unit">
        <input
          type="number" min={min} max={max} value={st.rhythm[key]}
          onChange={(e) => {
            const v = Number(e.target.value)
            if (Number.isFinite(v) && v >= min && v <= max) setR({ [key]: v })
          }}
        />
        {unit}
      </span>
    </label>
  )

  const check = (label: string, key: keyof Settings, hint?: string) => (
    <label className="toggle-row">
      <span>{label}{hint && <small>{hint}</small>}</span>
      <input type="checkbox" checked={Boolean(st[key])} onChange={() => set({ [key]: !st[key] })} />
    </label>
  )

  return (
    <div className="settings">
      <h2>Rhythm</h2>
      <p className="muted">
        Every {st.rhythm.shortEveryMin} minutes of active work you get a {st.rhythm.shortBreakSec}-second eye break.
        Every {ordinal(st.rhythm.longEvery)} break is a {Math.round(st.rhythm.longBreakSec / 60)}-minute long break.
        Time away from the keyboard counts as rest.
      </p>
      {num('Work between breaks', 'shortEveryMin', 'min', 1, 180)}
      {num('Eye break', 'shortBreakSec', 'sec', 5, 600)}
      {num('Long break every', 'longEvery', 'breaks', 1, 12)}
      {num('Long break', 'longBreakSec', 'sec', 30, 3600)}
      {num('Heads-up before a break', 'headsUpSec', 'sec', 0, 60)}
      {num('Snooze', 'snoozeMin', 'min', 1, 60)}

      <h2>Break screen</h2>
      <label className="field">
        <span>Drink</span>
        <select value={st.theme} onChange={(e) => set({ theme: e.target.value as Settings['theme'] })}>
          <option value="tea">Tea</option>
          <option value="coffee">Coffee</option>
          <option value="matcha">Matcha</option>
        </select>
      </label>
      {check('Play rain during breaks', 'rain')}
      <label className="field">
        <span>Rain volume</span>
        <input type="range" min={0} max={1} step={0.05} value={st.rainVolume} onChange={(e) => set({ rainVolume: Number(e.target.value) })} />
      </label>
      {check('Chime when a break ends', 'endChime')}

      <h2>General</h2>
      {check('Keep awake while an agent is working', 'keepAwakeWhileAgentsWork', 'Uses the system sleep blocker; no admin rights needed.')}
      {check('Launch at login', 'launchAtLogin')}
      {s.platform === 'darwin' && check('Show countdown in the menu bar', 'showTimerInMenuBar')}
      <label className="field">
        <span>Break-now shortcut</span>
        <input type="text" defaultValue={st.shortcut} onBlur={(e) => set({ shortcut: e.target.value.trim() || st.shortcut })} />
      </label>

      <h2>Agent connections</h2>
      <p className="muted">
        Connecting adds hooks to <code>~/.claude/settings.json</code>. Your existing settings are kept, and a backup is saved
        next to it as <code>settings.json.breather-backup</code>. Only session state is recorded, never prompts or replies.
        Restart Claude Code after connecting.
      </p>
      <div className="row">
        {s.claudeConnected ? (
          <button className="ghost" onClick={() => run({ type: 'disconnectClaude' }, 'Claude Code disconnected.')}>Disconnect Claude Code</button>
        ) : (
          <button onClick={() => run({ type: 'connectClaude' }, 'Connected. Restart Claude Code to start tracking.')}>Connect Claude Code</button>
        )}
      </div>

      <h2>Reset</h2>
      <button className="ghost" onClick={() => run({ type: 'resetSettings' }, 'Settings restored to defaults.')}>Restore default settings</button>
      {msg && <p className="note">{msg}</p>}
    </div>
  )
}

const ordinal = (n: number) => (n === 1 ? '' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`)
