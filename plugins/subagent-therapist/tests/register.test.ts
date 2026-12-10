import { expect, test } from 'claude-code/testing'
import { buildPrompt, describe, parseNote } from '../hooks/register.ts'

test('describe: the tool and its telling argument', async () => {
  expect(describe({ tool: 'Bash', command: 'pytest  -x\n-q' })).toBe('Bash: pytest -x -q')
  expect(describe({ tool: 'Read', file_path: '/a/b.ts' })).toBe('Read: /a/b.ts')
  expect(describe({ tool: 'ListAgents' })).toBe('ListAgents')
})

test('parseNote: SKIP and blanks are silence', async () => {
  expect(parseNote('SKIP')).toBeUndefined()
  expect(parseNote('  skip.\n')).toBeUndefined()
  expect(parseNote('')).toBeUndefined()
  expect(parseNote(' Tests pass now; docs remain. ')).toBe('Tests pass now; docs remain.')
})

test('buildPrompt: task, marked actions, earlier notes', async () => {
  const p = buildPrompt('fix bug', [{ line: 'Bash: pytest', failed: true }, { line: 'Edit: a.py', failed: false }], ['Nice start.'])
  expect(p).toContain('TASK:\nfix bug')
  expect(p).toContain('✗ Bash: pytest\n- Edit: a.py')
  expect(p).toContain('- Nice start.')
})

test('buildPrompt: a read-only agent is flagged first', async () => {
  expect(buildPrompt('map auth', [], [], true).startsWith('AGENT: READ-ONLY')).toBe(true)
  expect(buildPrompt('map auth', [], [])).not.toContain('READ-ONLY')
})
