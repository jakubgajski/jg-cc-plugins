import { expect, mock, test } from 'claude-code/testing'
import type { AgentInfo, On } from 'claude-code'
import { heavy, fill } from '../hooks/register.ts'

const E = [
  'pytest', 'vitest', 'jest', 'playwright test', 'npm test', 'npm build', 'pnpm test', 'pnpm build',
  'yarn test', 'yarn build', 'bun test', 'make test', 'make build', 'cargo test', 'cargo build',
  'go test', 'go build', 'mvn', 'gradle', './gradlew', 'tox', 'nox',
]

test('heavy: test and build runs, through wrappers and chains', async () => {
  for (const cmd of [
    'pytest -x',
    'cd a && timeout 560 uv run pytest -q',
    'CI=1 pnpm build',
    'pnpm --dir src/frontend test:unit',
    'make -C x test',
    './gradlew build',
    'ls; npm run test',
    '.venv/bin/pytest -q',
    'uv run python3 -m pytest tests',
    'pnpm --dir web exec vitest run',
    'pnpm vitest',
    'src/frontend/node_modules/.bin/playwright test',
  ])
    expect([cmd, heavy(cmd, E)]).toEqual([cmd, true])
})

test('heavy: mentions, quotes, heredocs and near-misses are not runs', async () => {
  for (const cmd of [
    'grep -rn pytest src',
    'echo "make test"',
    "cat > f <<'EOF'\nrun make test\nEOF",
    'cat > f <<EOF\npytest\nEOF',
    'pnpm testing',
    'git add .',
    'npx playwright show-report',
    "cat > r.md <<'END-REPORT'\nmake test\nEND-REPORT",
    'cat <<-EOF\n\tpytest\n\tEOF',
    'python3 -m http.server',
  ])
    expect([cmd, heavy(cmd, E)]).toEqual([cmd, false])
})

test('heavy: an empty list refuses nothing', async () => {
  expect(heavy('pytest', [])).toBe(false)
})

test('fill replaces every placeholder and leaves plain text alone', async () => {
  expect(fill('over {mins} min, {mins}!', { mins: 51 })).toBe('over 51 min, 51!')
  expect(fill('stop', { mins: 51 })).toBe('stop')
  expect(fill('{tokens} tok', { tokens: 300000 })).toBe('300000 tok')
})

// The engine beneath the plugin: every tool answers "ran", and the agent list
// is whatever the test holds in `agents`.
const world = (on: On, agents: Partial<AgentInfo>[] = []) => {
  on('tool.call', (_, e) =>
    ((e as { command?: string }).command === 'false' ? { isError: true, result: 'boom', text: 'boom' } : { result: 'ran' }) as never)
  on('agent.list', () => ({ value: agents as AgentInfo[] }))
  return mock.clock(on)
}
const bash = (command: string, agentId?: string) => ({ tool: 'Bash', command, agentId }) as never
const MIN = 60_000

test('past the time limit: heavy runs refused, the rest carry the note', { options: { limit_minutes: 1 } }, async ($, on) => {
  const clock = world(on)
  expect(await $.tool.call(bash('pytest', 'a1'))).toEqual({ result: 'ran' })
  await $.tool.call(bash('ls'))
  await clock.advance(MIN)
  expect((await $.tool.call(bash('pytest', 'a1'))).deny).toContain('Time limit reached (1 min)')
  expect((await $.tool.call(bash('ls', 'a1'))).context?.at(-1)).toContain('Time limit reached (1 min)')
  // the main loop is never limited
  expect(await $.tool.call(bash('pytest'))).toEqual({ result: 'ran' })
  // another agent has its own clock
  expect(await $.tool.call(bash('pytest', 'a2'))).toEqual({ result: 'ran' })
})

test('a message to a finished agent restarts its clock; to a running one, not', { options: { limit_minutes: 1 } }, async ($, on) => {
  const agents: Partial<AgentInfo>[] = [{ id: 'a1', name: 'fixer', status: 'running', tokenCount: 0 }]
  const clock = world(on, agents)
  await $.tool.call(bash('ls', 'a1'))
  await clock.advance(MIN)
  await $.tool.call({ tool: 'SendMessage', to: 'fixer', message: 'also this' } as never)
  expect((await $.tool.call(bash('pytest', 'a1'))).deny).toBeDefined()
  agents[0]!.status = 'completed'
  await $.tool.call({ tool: 'SendMessage', to: 'fixer', message: 'round two' } as never)
  expect(await $.tool.call(bash('pytest', 'a1'))).toEqual({ result: 'ran' })
})

test('past the token limit: a nudge that refuses nothing', { options: { limit_minutes: 0, token_limit: 1000 } }, async ($, on) => {
  const agents: Partial<AgentInfo>[] = [{ id: 'a1', status: 'running', tokenCount: 999 }]
  const clock = world(on, agents)
  expect(await $.tool.call(bash('pytest', 'a1'))).toEqual({ result: 'ran' })
  agents[0]!.tokenCount = 1000
  await clock.advance(600 * MIN) // the time limit is off
  const r = await $.tool.call(bash('pytest', 'a1'))
  expect(r.deny).toBeUndefined()
  expect(r.context?.at(-1)).toContain('Your context is at 1000 tokens')
  // an agent the list does not name gets no token check
  expect(await $.tool.call(bash('pytest', 'wf-1'))).toEqual({ result: 'ran' })
})

test('both limits crossed: the time text wins and heavy runs are refused', { options: { limit_minutes: 1, token_limit: 10 } }, async ($, on) => {
  const clock = world(on, [{ id: 'a1', status: 'running', tokenCount: 50 }])
  await $.tool.call(bash('ls', 'a1'))
  await clock.advance(MIN)
  expect((await $.tool.call(bash('pytest', 'a1'))).deny).toContain('Time limit reached')
})

const send = (to: string, agentId?: string) => ({ tool: 'SendMessage', to, message: 'round two', agentId }) as never

test('restart: an agent dropped from the list, a " [ref]" name, every finished namesake, a parent resuming its child', { options: { limit_minutes: 1 } }, async ($, on) => {
  const agents: Partial<AgentInfo>[] = [
    { id: 'a1', name: 'fixer', status: 'completed', tokenCount: 0 },
    { id: 'a2', name: 'fixer', status: 'completed', tokenCount: 0 },
  ]
  const clock = world(on, agents)
  for (const id of ['a1', 'a2', 'gone', 'kid']) await $.tool.call(bash('ls', id))
  await clock.advance(MIN)
  await $.tool.call(send('fixer [ab12]'))
  await $.tool.call(send('gone'))
  await $.tool.call(send('kid', 'parent'))
  for (const id of ['a1', 'a2', 'gone', 'kid']) expect([id, await $.tool.call(bash('pytest', id))]).toEqual([id, { result: 'ran' }])
})

test('an errored result carries the note too', { options: { limit_minutes: 1 } }, async ($, on) => {
  const clock = world(on)
  await $.tool.call(bash('ls', 'a1'))
  await clock.advance(MIN)
  const r = await $.tool.call(bash('false', 'a1'))
  expect(r.isError).toBe(true)
  expect(r.context?.at(-1)).toContain('Time limit reached')
})

const report = (agentId: string, text = 'done: a; left: b') =>
  ({ agentId, subagentType: 'general-purpose', provider: { plugin: 'engine', tier: 'core' }, status: 'completed', text }) as never
const reporting = (on: On) => on('agent.report', (_, e) => ({ text: (e as { text: string }).text }))

test('the parent reads an advisory note past the time limit; a resume is allowed and clears it', { options: { limit_minutes: 1 } }, async ($, on) => {
  const agents: Partial<AgentInfo>[] = [{ id: 'a1', name: 'fixer', status: 'running', tokenCount: 0 }]
  const clock = world(on, agents)
  reporting(on)
  expect((await $.agent.report(report('a1'))).text).toBe('done: a; left: b') // no hand-off, no note
  await $.tool.call(bash('ls', 'a1'))
  await clock.advance(2 * MIN)
  await $.tool.call(bash('ls', 'a1'))
  const r = await $.agent.report(report('a1'))
  expect(r.text).toStartWith('done: a; left: b\n\n')
  expect(r.text).toContain('time limit (2 min)')
  expect(r.text).toContain('stronger model')
  agents[0]!.status = 'completed'
  expect((await $.tool.call(send('fixer'))).deny).toBeUndefined()
  expect((await $.agent.report(report('a1'))).text).toBe('done: a; left: b')
})

test('past the context limit: a firm note, and a message to the finished agent is refused', { options: { limit_minutes: 0, token_limit: 1000 } }, async ($, on) => {
  const agents: Partial<AgentInfo>[] = [{ id: 'a1', name: 'fixer', status: 'running', tokenCount: 1200 }]
  world(on, agents)
  reporting(on)
  await $.tool.call(bash('ls', 'a1'))
  // a correction to a running agent still goes through
  expect((await $.tool.call(send('fixer'))).deny).toBeUndefined()
  const r = await $.agent.report(report('a1'))
  expect(r.text).toContain('context limit (1200 tokens)')
  expect(r.text).toContain('new Agent')
  agents[0]!.status = 'completed'
  expect((await $.tool.call(send('fixer [ab12]'))).deny).toContain('cannot be resumed')
  agents.length = 0 // dropped from the list: still refused by id
  expect((await $.tool.call(send('a1'))).deny).toContain('cannot be resumed')
  // another agent is untouched
  expect((await $.agent.report(report('a2'))).text).toBe('done: a; left: b')
})

test('a context hand-off outlasts a later time hand-off', { options: { limit_minutes: 1, token_limit: 10 } }, async ($, on) => {
  const clock = world(on, [{ id: 'a1', status: 'running', tokenCount: 50 }])
  reporting(on)
  await $.tool.call(bash('ls', 'a1'))
  await clock.advance(MIN)
  await $.tool.call(bash('ls', 'a1'))
  expect((await $.agent.report(report('a1'))).text).toContain('context limit (50 tokens)')
})

test('a consumed report is left alone', { options: { limit_minutes: 1 } }, async ($, on) => {
  const clock = world(on)
  on('agent.report', () => ({ consumed: 'kept' }))
  await $.tool.call(bash('ls', 'a1'))
  await clock.advance(MIN)
  await $.tool.call(bash('ls', 'a1'))
  expect(await $.agent.report(report('a1'))).toEqual({ consumed: 'kept' })
})
