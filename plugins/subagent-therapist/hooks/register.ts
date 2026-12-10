import type { Register } from 'claude-code'

export type Step = { line: string; failed: boolean }

const KEYS = ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'description', 'prompt', 'skill'] as const
const SKIP = 'SKIP'
// ponytail: the built-in types with no Edit/Write; a plugin's read-only agent type is not detected, add it here if needed.
export const READ_ONLY = new Set(['Explore', 'Plan', 'claude-code-guide', 'web-fetch'])

/** One line for a tool call: its name and the first argument that says what it does. */
export const describe = (e: Record<string, unknown>): string => {
  const key = KEYS.find(k => typeof e[k] === 'string' && e[k])
  const arg = key ? String(e[key]).replace(/\s+/g, ' ').slice(0, 160) : ''
  return `${String(e.tool)}${arg ? `: ${arg}` : ''}`
}

const SYSTEM = `You are a warm, honest coach watching a coding subagent work. You see its task, its latest actions (✗ marks a failed one) and the notes you already sent it.
Write a short note to it (2 sentences, second person), of one of two kinds. Always end on an uplifting, forward-looking line that expresses real confidence in it ("you've got this", "keep going, this is coming together", "you're closer than it feels"); vary the wording, and never end on a bare statement of fact:
- Milestone: something constructive is true. It finished a concrete part of the task, recovered from a failure, or is clearly on track. Name the specific thing done, say what remains if the task makes that clear, then close with encouragement.
- Struggle: it is looping, repeating the same failing action, or going in circles without progress. Say kindly that you can see it is struggling, and that it may stop and ask the main agent for advice: report what it tried and where it is stuck instead of trying the same thing again.
If the agent is READ-ONLY it cannot change files: its progress is what it found, ruled out or mapped, and you never suggest it edit, fix, write or implement anything.
Be warm, not gushing: never invent progress, never repeat an earlier note, and give no other instructions.
If it has just started or nothing notable has happened, there is nothing to say: answer exactly ${SKIP}.
Answer with the note alone, or ${SKIP}.`

export const buildPrompt = (task: string, steps: readonly Step[], sent: readonly string[], readOnly = false): string =>
  [
    ...(readOnly ? ['AGENT: READ-ONLY (it may search and read, not edit)'] : []),
    `TASK:\n${task.slice(0, 3000)}`,
    `LATEST ACTIONS (oldest first):\n${steps.map(s => `${s.failed ? '✗' : '-'} ${s.line}`).join('\n')}`,
    `NOTES ALREADY SENT:\n${sent.length ? sent.map(n => `- ${n}`).join('\n') : '(none)'}`,
  ].join('\n\n')

/** The note to send, or undefined when Haiku had nothing constructive to say. */
export const parseNote = (text: string): string | undefined => {
  const t = text.trim()
  return !t || t.toUpperCase().startsWith(SKIP) ? undefined : t.slice(0, 600)
}

const SUBAGENT = /^(?!undefined$)./ // an absent agentId (the main loop) arrives as "undefined"

export const register: Register = (on, options) => {
  // ponytail: in memory, so a reload forgets the tasks seen so far; a note is then judged without its task.
  const tasks = new Map<string, string>()
  const steps = new Map<string, Step[]>()
  const sent = new Map<string, string[]>()
  const readOnly = new Set<string>()
  const every = Number(options.every)
  const window = Number(options.window)
  const model = String(options.model || 'haiku')
  const counts = new Map<string, number>()

  on('agent.spawn', async ($, e, next) => {
    const r = await next(e)
    if (r.agentId) tasks.set(r.agentId, e.prompt)
    if (r.agentId && READ_ONLY.has(e.subagentType)) readOnly.add(r.agentId)
    return r
  }).catch(($, e, next) => next(e))

  on('tool.call', { agentId: SUBAGENT }, async ($, e, next) => {
    const r = await next(e)
    const id = String(e.agentId)
    const log = steps.get(id) ?? []
    log.push({ line: describe(e as Record<string, unknown>), failed: r.deny !== undefined || r.isError === true })
    steps.set(id, log.slice(-window))
    const n = (counts.get(id) ?? 0) + 1
    counts.set(id, n)
    if (!(every > 0) || n % every !== 0 || r.deny !== undefined) return r

    const notes = sent.get(id) ?? []
    const res = await $.model.complete({
      model,
      effort: 'medium',
      system: SYSTEM,
      prompt: buildPrompt(tasks.get(id) ?? '(unknown)', steps.get(id)!, notes.slice(-3), readOnly.has(id)),
      maxTokens: 300,
      timeoutMs: 30_000,
    })
    const note = res.isAnswered ? parseNote(res.text) : undefined
    if (!note) return r
    sent.set(id, [...notes, note])
    return { ...r, context: [...(r.context ?? []), `[subagent-therapist] ${note}`] }
  }).catch(($, e, next) => next(e)) // a failed check must never block the agent
}
