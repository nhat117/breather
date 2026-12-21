// Pure break-rhythm engine. No Electron imports, so it can be unit tested.
//
// Rhythm: a short break every `shortEveryMin` minutes of active work; every
// `longEvery`-th break is a long one. Default = 20 s at 20 and 40 min, 5 min
// at 60 min, then the cycle starts again.
// Idle time counts as rest: being away for a long break's length resets the cycle.

export interface RhythmSettings {
  shortEveryMin: number
  shortBreakSec: number
  longEvery: number
  longBreakSec: number
  headsUpSec: number
  snoozeMin: number
  /** Seconds without input after which we stop counting work time. */
  idleGraceSec: number
}

export const defaultRhythm: RhythmSettings = {
  shortEveryMin: 20,
  shortBreakSec: 20,
  longEvery: 3,
  longBreakSec: 300,
  headsUpSec: 10,
  snoozeMin: 5,
  idleGraceSec: 30
}

export type Phase = 'working' | 'headsUp' | 'onBreak' | 'paused'

export interface SchedulerState {
  phase: Phase
  /** Active work seconds since the last break. */
  workSec: number
  /** Which break of the cycle is next (0-based). */
  cycleIndex: number
  /** Extra work seconds owed because of a snooze. */
  snoozeSec: number
  /** Seconds left in the heads-up or break, else 0. */
  remainingSec: number
  /** Length of the current or next break. */
  breakSec: number
  breakKind: 'short' | 'long'
  pausedUntil: number | null
  breaksTaken: number
  breaksSkipped: number
}

export type SchedulerEvent =
  | { type: 'headsUp' }
  | { type: 'breakStarted' }
  | { type: 'breakEnded'; completed: boolean }
  | { type: 'naturalRest' }
  | { type: 'resumed' }

export class Scheduler {
  state: SchedulerState
  rhythm: RhythmSettings

  constructor(rhythm: RhythmSettings = defaultRhythm) {
    this.rhythm = rhythm
    this.state = {
      phase: 'working',
      workSec: 0,
      cycleIndex: 0,
      snoozeSec: 0,
      remainingSec: 0,
      breakSec: rhythm.shortBreakSec,
      breakKind: 'short',
      pausedUntil: null,
      breaksTaken: 0,
      breaksSkipped: 0
    }
    this.refreshNextBreak()
  }

  setRhythm(r: RhythmSettings) {
    this.rhythm = r
    if (this.state.phase === 'working') this.refreshNextBreak()
  }

  /** Seconds of work left before the next break is due. */
  get secondsUntilBreak(): number {
    const due = this.rhythm.shortEveryMin * 60 + this.state.snoozeSec
    return Math.max(0, due - this.state.workSec)
  }

  private refreshNextBreak() {
    const long = (this.state.cycleIndex + 1) % this.rhythm.longEvery === 0
    this.state.breakKind = long ? 'long' : 'short'
    this.state.breakSec = long ? this.rhythm.longBreakSec : this.rhythm.shortBreakSec
  }

  /** Advance one second. `idleSec` is the system idle time. `now` is epoch ms. */
  tick(idleSec: number, now: number): SchedulerEvent[] {
    const s = this.state
    const events: SchedulerEvent[] = []

    if (s.phase === 'paused') {
      if (s.pausedUntil !== null && now >= s.pausedUntil) {
        s.phase = 'working'
        s.pausedUntil = null
        events.push({ type: 'resumed' })
      }
      return events
    }

    if (s.phase === 'onBreak') {
      s.remainingSec -= 1
      if (s.remainingSec <= 0) events.push(...this.finishBreak(true))
      return events
    }

    if (s.phase === 'headsUp') {
      s.remainingSec -= 1
      if (s.remainingSec <= 0) events.push(...this.startBreak())
      return events
    }

    // working
    if (idleSec >= this.rhythm.longBreakSec) {
      if (s.workSec > 0 || s.cycleIndex > 0) {
        this.resetCycle()
        events.push({ type: 'naturalRest' })
      }
      return events
    }
    if (idleSec < this.rhythm.idleGraceSec) s.workSec += 1

    if (this.secondsUntilBreak <= 0) {
      s.phase = 'headsUp'
      s.remainingSec = this.rhythm.headsUpSec
      events.push({ type: 'headsUp' })
    }
    return events
  }

  startBreak(): SchedulerEvent[] {
    const s = this.state
    if (s.phase === 'onBreak') return []
    if (s.phase === 'paused') {
      s.pausedUntil = null
    }
    this.refreshNextBreak()
    s.phase = 'onBreak'
    s.remainingSec = s.breakSec
    return [{ type: 'breakStarted' }]
  }

  /** Take a specific break right now (from the menu or the shortcut). */
  startBreakNow(kind?: 'short' | 'long'): SchedulerEvent[] {
    const ev = this.startBreak()
    if (kind) {
      this.state.breakKind = kind
      this.state.breakSec = kind === 'long' ? this.rhythm.longBreakSec : this.rhythm.shortBreakSec
      this.state.remainingSec = this.state.breakSec
    }
    return ev
  }

  skip(): SchedulerEvent[] {
    if (this.state.phase !== 'onBreak' && this.state.phase !== 'headsUp') return []
    return this.finishBreak(false)
  }

  snooze(): SchedulerEvent[] {
    const s = this.state
    if (s.phase !== 'onBreak' && s.phase !== 'headsUp') return []
    const wasBreak = s.phase === 'onBreak'
    s.phase = 'working'
    s.remainingSec = 0
    s.snoozeSec = Math.max(0, s.workSec - this.rhythm.shortEveryMin * 60) + this.rhythm.snoozeMin * 60
    return wasBreak ? [{ type: 'breakEnded', completed: false }] : []
  }

  pause(minutes: number | null, now: number) {
    const s = this.state
    s.phase = 'paused'
    s.remainingSec = 0
    s.pausedUntil = minutes === null ? null : now + minutes * 60_000
  }

  resume(): SchedulerEvent[] {
    if (this.state.phase !== 'paused') return []
    this.state.phase = 'working'
    this.state.pausedUntil = null
    return [{ type: 'resumed' }]
  }

  private finishBreak(completed: boolean): SchedulerEvent[] {
    const s = this.state
    const wasBreak = s.phase === 'onBreak'
    if (completed) s.breaksTaken += 1
    else s.breaksSkipped += 1
    s.cycleIndex = s.breakKind === 'long' ? 0 : (s.cycleIndex + 1) % this.rhythm.longEvery
    s.phase = 'working'
    s.workSec = 0
    s.snoozeSec = 0
    s.remainingSec = 0
    this.refreshNextBreak()
    return wasBreak ? [{ type: 'breakEnded', completed }] : []
  }

  private resetCycle() {
    const s = this.state
    s.workSec = 0
    s.snoozeSec = 0
    s.cycleIndex = 0
    this.refreshNextBreak()
  }
}
