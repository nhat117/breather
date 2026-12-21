import { useEffect, useRef, useState } from 'react'
import { api, clock, compact, usd, useSnapshot, type Snapshot } from '../api'
import { Drink } from '../components/Drink'
import { chime } from '../audio'

const stateLabel = { working: 'Working', needsAttention: 'Needs you', idle: 'Waiting' } as const

export function Panel() {
  const s = useSnapshot()
  const [pauseOpen, setPauseOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const taken = useRef<number | null>(null)

  // The panel window lives for the whole session, so it plays the end-of-break chime.
  useEffect(() => {
    if (!s) return
    if (taken.current !== null && s.breaksTaken > taken.current && s.settings.endChime) chime()
    taken.current = s.breaksTaken
  }, [s?.breaksTaken])

  if (!s) return <div className="panel" />
  const run = async (a: Record<string, unknown>) => {
    const r = await api.action(a)
    setError(r.ok ? null : (r.error ?? 'Something went wrong'))
  }

  const total = s.settings.rhythm.shortEveryMin * 60
  const progress = s.phase === 'working' ? 1 - s.secondsUntilBreak / Math.max(total, 1) : 0

  return (
    <div className="panel">
      <section className="hero">
        <Drink theme={s.settings.theme} progress={1 - progress} size={72} />
        <div>
          <div className="eyebrow">{heroLabel(s)}</div>
          <div className="hero-time">{heroTime(s)}</div>
          <div className="muted">
            {s.breaksTaken} taken · {s.breaksSkipped} skipped this session
          </div>
        </div>
      </section>

      <div className="row">
        <button onClick={() => run({ type: 'startBreak' })}>Take a break</button>
        {s.phase === 'paused' ? (
          <button className="ghost" onClick={() => run({ type: 'resume' })}>Resume</button>
        ) : (
          <button className="ghost" onClick={() => setPauseOpen(!pauseOpen)}>Pause…</button>
        )}
      </div>
      {pauseOpen && s.phase !== 'paused' && (
        <div className="row chips">
          {[30, 60, 120].map((m) => (
            <button key={m} className="chip" onClick={() => { setPauseOpen(false); run({ type: 'pause', minutes: m }) }}>
              {m < 60 ? `${m} min` : `${m / 60} h`}
            </button>
          ))}
          <button className="chip" onClick={() => { setPauseOpen(false); run({ type: 'pause', minutes: null }) }}>
            Until I resume
          </button>
        </div>
      )}

      <label className="toggle-row">
        <span>
          Keep computer awake
          <small>{s.keepAwake && !s.settings.keepAwake ? 'On while an agent is working' : s.keepAwake ? 'On' : 'Normal sleep allowed'}</small>
        </span>
        <input type="checkbox" checked={s.settings.keepAwake} onChange={() => run({ type: 'toggleKeepAwake' })} />
      </label>

      <h3>Agents</h3>
      {!s.claudeConnected && (
        <div className="card">
          <p className="muted">Connect Claude Code to see when a session is working or waiting for you.</p>
          <button onClick={() => run({ type: 'connectClaude' })}>Connect Claude Code</button>
        </div>
      )}
      {s.claudeConnected && s.sessions.length === 0 ? (
        <p className="muted">No active sessions.</p>
      ) : s.sessions.length > 0 && (
        <ul className="sessions">
          {s.sessions.map((x) => (
            <li key={`${x.client}-${x.sessionId}`}>
              <span className={`dot ${x.state}`} />
              <span className="grow">{x.project || 'No project'}</span>
              <span className="muted">{stateLabel[x.state]}</span>
            </li>
          ))}
        </ul>
      )}

      <h3>
        Claude Code usage
        <button className="link" onClick={() => run({ type: 'refreshUsage' })}>Refresh</button>
      </h3>
      <Usage s={s} />

      {error && <p className="error">{error}</p>}

      <footer>
        <button className="link" onClick={() => run({ type: 'openSettings' })}>Settings</button>
        <button className="link" onClick={() => run({ type: 'quit' })}>Quit</button>
      </footer>
    </div>
  )
}

function heroLabel(s: Snapshot) {
  if (s.phase === 'paused') return 'Breaks paused'
  if (s.phase === 'onBreak') return 'On a break'
  if (s.phase === 'headsUp') return 'Break starting'
  return s.breakKind === 'long' ? 'Next: long break' : 'Next: eye break'
}

function heroTime(s: Snapshot) {
  if (s.phase === 'paused') {
    return s.pausedUntil ? `until ${new Date(s.pausedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : '—'
  }
  if (s.phase === 'onBreak' || s.phase === 'headsUp') return clock(s.remainingSec)
  return clock(s.secondsUntilBreak)
}

function Usage({ s }: { s: Snapshot }) {
  if (s.usageError) return <p className="error">{s.usageError}</p>
  const u = s.usage
  if (!u) return <p className="muted">Reading local logs…</p>
  if (u.scannedFiles === 0) return <p className="muted">No Claude Code logs from the last 7 days.</p>
  const todayCost = u.today.reduce((a, m) => a + (m.costUsd ?? 0), 0)
  const todayTokens = u.today.reduce((a, m) => a + m.input + m.output + m.cacheWrite + m.cacheRead, 0)
  const max = Math.max(...u.daily.map((d) => d.costUsd), 0.01)
  return (
    <div className="usage">
      <div className="stats">
        <div><b>{usd(todayCost)}</b><small>today · {compact(todayTokens)}</small></div>
        <div><b>{usd(u.last5h.costUsd)}</b><small>last 5 h · {compact(u.last5h.tokens)}</small></div>
        <div><b>{usd(u.last7d.costUsd)}</b><small>7 days · {compact(u.last7d.tokens)}</small></div>
      </div>
      <div className="bars" title="Estimated cost per day, last 7 days">
        {u.daily.map((d) => (
          <div key={d.day} className="bar" style={{ height: `${Math.max(4, (d.costUsd / max) * 100)}%` }} title={`${d.day}: ${usd(d.costUsd)}`} />
        ))}
      </div>
      <ul className="models">
        {u.today.map((m) => (
          <li key={m.model}>
            <span className="grow">{m.model.replace(/^claude-/, '')}</span>
            <span className="muted">{compact(m.input + m.output + m.cacheWrite + m.cacheRead)}</span>
            <span>{usd(m.costUsd)}</span>
          </li>
        ))}
      </ul>
      <small className="muted">Estimates from local logs. Totals include cached tokens.</small>
    </div>
  )
}
