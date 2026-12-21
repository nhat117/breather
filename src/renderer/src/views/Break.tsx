import { useEffect, useRef } from 'react'
import { api, clock, useSnapshot } from '../api'
import { Drink } from '../components/Drink'
import { startRain } from '../audio'

const prompts = {
  short: ['Look at something far away.', 'Let your eyes go soft. Blink slowly.', 'Drop your shoulders. Unclench your jaw.'],
  long: ['Stand up and stretch.', 'Refill your drink. Walk a few steps.', 'Step away. The work will still be here.']
}

export function Break({ primary }: { primary: boolean }) {
  const s = useSnapshot()
  const line = useRef<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && api.action({ type: 'skip' })
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const rainOn = primary && s?.settings.rain
  const volume = s?.settings.rainVolume ?? 0
  useEffect(() => {
    if (!rainOn || volume <= 0) return
    return startRain(volume)
  }, [rainOn, volume])

  if (!s) return <div className="break" />
  const list = prompts[s.breakKind]
  line.current ??= list[Math.floor(Math.random() * list.length)]
  const progress = s.breakSec ? 1 - s.remainingSec / s.breakSec : 0

  if (!primary) {
    return (
      <div className="break secondary">
        <div className="break-time small">{clock(s.remainingSec)}</div>
      </div>
    )
  }

  return (
    <div className="break">
      <Drink theme={s.settings.theme} progress={progress} size={220} />
      <div className="break-kind">{s.breakKind === 'long' ? 'Long break' : 'Eye break'}</div>
      <div className="break-time">{clock(s.remainingSec)}</div>
      <p className="break-line">{line.current}</p>
      <div className="break-actions">
        <button onClick={() => api.action({ type: 'snooze' })}>Snooze {s.settings.rhythm.snoozeMin} min</button>
        <button className="ghost" onClick={() => api.action({ type: 'skip' })}>Skip <kbd>Esc</kbd></button>
        <button className="ghost" onClick={() => api.setSettings({ rain: !s.settings.rain })}>
          {s.settings.rain ? 'Rain off' : 'Rain on'}
        </button>
      </div>
    </div>
  )
}
