// Rain and chime made with WebAudio, so the app ships no audio files.
let ctx: AudioContext | null = null
const ac = () => (ctx ??= new AudioContext())

export function startRain(volume: number): () => void {
  const c = ac()
  const len = c.sampleRate * 4
  const buf = c.createBuffer(2, len, c.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let last = 0
    for (let i = 0; i < len; i++) {
      // Brown-ish noise for the body of the rain, with sparse droplets on top.
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02
      const drop = Math.random() < 0.0009 ? (Math.random() * 2 - 1) * 0.6 : 0
      d[i] = last * 3.2 + drop
    }
  }
  const src = c.createBufferSource()
  src.buffer = buf
  src.loop = true
  const lp = c.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 2400
  const gain = c.createGain()
  gain.gain.value = 0
  gain.gain.linearRampToValueAtTime(volume, c.currentTime + 2)
  src.connect(lp).connect(gain).connect(c.destination)
  src.start()
  return () => {
    gain.gain.cancelScheduledValues(c.currentTime)
    gain.gain.setValueAtTime(gain.gain.value, c.currentTime)
    gain.gain.linearRampToValueAtTime(0, c.currentTime + 0.8)
    setTimeout(() => src.stop(), 900)
  }
}

export function chime() {
  const c = ac()
  const t = c.currentTime
  ;[659.25, 987.77, 1318.5].forEach((f, i) => {
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = 'sine'
    o.frequency.value = f
    g.gain.setValueAtTime(0, t + i * 0.18)
    g.gain.linearRampToValueAtTime(0.18, t + i * 0.18 + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 1.6)
    o.connect(g).connect(c.destination)
    o.start(t + i * 0.18)
    o.stop(t + i * 0.18 + 1.7)
  })
}
