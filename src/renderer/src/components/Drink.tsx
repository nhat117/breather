import type { Settings } from '../api'

const palette: Record<Settings['theme'], { liquid: string; foam: string; cup: string }> = {
  tea: { liquid: '#c8843a', foam: '#e0a660', cup: '#f2ece2' },
  coffee: { liquid: '#5a3a26', foam: '#c9a27c', cup: '#ece6dc' },
  matcha: { liquid: '#7fa33c', foam: '#b8d27a', cup: '#efe9dd' }
}

/** A cup that empties as the break progresses. `progress` runs from 0 to 1. */
export function Drink({ theme, progress, size = 180 }: { theme: Settings['theme']; progress: number; size?: number }) {
  const p = palette[theme]
  const level = 30 + 62 * Math.min(1, Math.max(0, progress)) // liquid top y, 30 = full, 92 = empty
  return (
    <svg width={size} height={size} viewBox="0 0 140 140" className="drink" aria-hidden>
      <g className="steam" stroke={p.cup} strokeWidth="3" fill="none" strokeLinecap="round" opacity={0.7 * (1 - progress)}>
        <path d="M52 24 q-6 -8 0 -16 q6 -8 0 -16" />
        <path d="M70 26 q-6 -8 0 -16 q6 -8 0 -16" />
        <path d="M88 24 q-6 -8 0 -16 q6 -8 0 -16" />
      </g>
      <defs>
        <clipPath id="cup-inside">
          <path d="M30 30 h80 l-8 62 q-2 12 -14 12 h-36 q-12 0 -14 -12 z" />
        </clipPath>
      </defs>
      <g clipPath="url(#cup-inside)">
        <rect x="20" y={level} width="100" height="90" fill={p.liquid} style={{ transition: 'y 1s linear' }} />
        <rect x="20" y={level} width="100" height="4" fill={p.foam} style={{ transition: 'y 1s linear' }} />
      </g>
      <path d="M30 30 h80 l-8 62 q-2 12 -14 12 h-36 q-12 0 -14 -12 z" fill="none" stroke={p.cup} strokeWidth="5" strokeLinejoin="round" />
      <path d="M108 44 q20 0 18 18 q-2 16 -22 18" fill="none" stroke={p.cup} strokeWidth="5" strokeLinecap="round" />
      <ellipse cx="70" cy="114" rx="52" ry="7" fill="none" stroke={p.cup} strokeWidth="4" />
    </svg>
  )
}
