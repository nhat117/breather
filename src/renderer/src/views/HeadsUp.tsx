import { api, useSnapshot } from '../api'
import { Drink } from '../components/Drink'

export function HeadsUp() {
  const s = useSnapshot()
  if (!s) return null
  return (
    <div className="headsup">
      <Drink theme={s.settings.theme} progress={0} size={64} />
      <div className="headsup-body">
        <div className="headsup-title">Break in {s.remainingSec}s</div>
        <div className="headsup-sub">
          {s.breakKind === 'long' ? `${Math.round(s.breakSec / 60)} min to stretch` : `${s.breakSec} s for your eyes`}
        </div>
        <div className="headsup-actions">
          <button onClick={() => api.action({ type: 'startBreak' })}>Start now</button>
          <button className="ghost" onClick={() => api.action({ type: 'snooze' })}>Snooze</button>
          <button className="ghost" onClick={() => api.action({ type: 'skip' })}>Skip</button>
        </div>
      </div>
    </div>
  )
}
