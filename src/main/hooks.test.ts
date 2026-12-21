import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { addOurHooks, stripOurHooks, hasOurHooks, CLAUDE_EVENTS } from './hooks.ts'

const userSettings = () => ({
  model: 'opus',
  permissions: { allow: ['Bash(ls)'] },
  hooks: {
    Stop: [{ matcher: '', hooks: [{ type: 'command', command: 'say done' }] }],
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: './guard.sh' }] }]
  }
})

test('connect keeps existing settings and hooks', () => {
  const s = addOurHooks(userSettings(), '"/x/breather-hook.sh" claude-code "/d"')
  assert.equal(s.model, 'opus')
  assert.deepEqual(s.permissions, { allow: ['Bash(ls)'] })
  assert.equal(s.hooks!.Stop[0].hooks[0].command, 'say done')
  assert.equal(s.hooks!.PreToolUse[0].matcher, 'Bash')
  for (const ev of CLAUDE_EVENTS) assert.ok(s.hooks![ev].some((e) => e.hooks[0].command.includes('breather-hook')))
  assert.ok(hasOurHooks(s))
})

test('connecting twice does not duplicate hooks', () => {
  const s = addOurHooks(addOurHooks(userSettings(), 'a breather-hook'), 'b breather-hook')
  assert.equal(s.hooks!.Stop.length, 2)
})

test('disconnect restores the original settings exactly', () => {
  const s = stripOurHooks(addOurHooks(userSettings(), 'breather-hook'))
  assert.deepEqual(s, userSettings())
  assert.equal(hasOurHooks(s), false)
  assert.deepEqual(stripOurHooks(addOurHooks({}, 'breather-hook')), {})
})

test('bridge writes session state and never prints', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const src = readFileSync(join(here, 'agents.ts'), 'utf8').match(/String\.raw`([\s\S]*?)`\r?\n/)![1]
  const tmp = mkdtempSync(join(tmpdir(), 'breather-'))
  const bridge = join(tmp, 'bridge.cjs')
  writeFileSync(bridge, src)
  const dir = join(tmp, 'agents')
  const send = (e: object) =>
    execFileSync(process.execPath, [bridge, 'claude-code', dir], { input: JSON.stringify(e) }).toString()
  const base = { session_id: 'abc123', cwd: '/Users/me/my-project' }

  assert.equal(send({ ...base, hook_event_name: 'UserPromptSubmit', prompt: 'secret prompt' }), '')
  const file = join(dir, 'claude-code-abc123.json')
  let st = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(st.state, 'working')
  assert.equal(st.project, 'my-project')
  assert.ok(!readFileSync(file, 'utf8').includes('secret'))

  send({ ...base, hook_event_name: 'Notification', message: 'needs permission' })
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).state, 'needsAttention')
  send({ ...base, hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion' })
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).state, 'needsAttention')
  send({ ...base, hook_event_name: 'Stop' })
  st = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(st.state, 'idle')
  send({ ...base, hook_event_name: 'SessionEnd' })
  assert.equal(existsSync(file), false)
  assert.deepEqual(readdirSync(dir), []) // no temp files left behind
  assert.equal(send({ hook_event_name: 'Stop' }).length, 0) // garbage input: still silent
})
