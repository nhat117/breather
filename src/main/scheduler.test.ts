import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scheduler, defaultRhythm } from './scheduler.ts'

const run = (s: Scheduler, seconds: number, idle = 0) => {
  const events = []
  for (let i = 0; i < seconds; i++) events.push(...s.tick(idle, Date.now()))
  return events
}

test('default rhythm: short, short, long', () => {
  const s = new Scheduler(defaultRhythm)
  const kinds: string[] = []
  for (let n = 0; n < 4; n++) {
    run(s, 20 * 60)
    assert.equal(s.state.phase, 'headsUp')
    run(s, defaultRhythm.headsUpSec)
    assert.equal(s.state.phase, 'onBreak')
    kinds.push(`${s.state.breakKind}:${s.state.breakSec}`)
    run(s, s.state.breakSec)
    assert.equal(s.state.phase, 'working')
  }
  assert.deepEqual(kinds, ['short:20', 'short:20', 'long:300', 'short:20'])
  assert.equal(s.state.breaksTaken, 4)
})

test('idle time does not count as work, long idle resets the cycle', () => {
  const s = new Scheduler(defaultRhythm)
  run(s, 600)
  run(s, 100, 60) // idle past the grace period
  assert.equal(s.state.workSec, 600)
  const ev = run(s, 1, 300)
  assert.equal(ev[0]?.type, 'naturalRest')
  assert.equal(s.state.workSec, 0)
})

test('snooze delays the break by five minutes', () => {
  const s = new Scheduler(defaultRhythm)
  run(s, 20 * 60)
  s.snooze()
  assert.equal(s.state.phase, 'working')
  assert.equal(s.secondsUntilBreak, 300)
  run(s, 300)
  assert.equal(s.state.phase, 'headsUp')
})

test('skip ends the break and counts it as skipped', () => {
  const s = new Scheduler(defaultRhythm)
  s.startBreakNow('long')
  assert.equal(s.state.remainingSec, 300)
  const ev = s.skip()
  assert.deepEqual(ev, [{ type: 'breakEnded', completed: false }])
  assert.equal(s.state.breaksSkipped, 1)
  assert.equal(s.state.cycleIndex, 0)
})

test('timed pause resumes automatically', () => {
  const s = new Scheduler(defaultRhythm)
  const now = Date.now()
  s.pause(30, now)
  assert.equal(s.tick(0, now + 29 * 60_000).length, 0)
  assert.equal(s.tick(0, now + 30 * 60_000)[0]?.type, 'resumed')
})
