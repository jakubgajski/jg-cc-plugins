import type { Register } from 'claude-code'

// Words a heavy command can start with before the tool itself:
// `timeout 560 uv run pytest`, `poetry run pytest`, `npx vitest`.
const WRAPPERS = new Set(['timeout', 'time', 'nice', 'env', 'exec', 'uv', 'poetry', 'run', 'npx', 'pnpx', 'bunx'])
// Package managers that run another tool by name further on:
// `pnpm --dir web exec vitest`, `pnpm vitest run`, `yarn playwright test`.
const RUNNERS = new Set(['npm', 'pnpm', 'yarn', 'bun'])
// A message to an agent in one of these has ended its round: it starts a new one.
const FINISHED = new Set(['completed', 'failed', 'killed'])
// The engine reads a RegExp leaf against the value as a string, so an absent
// `agentId` (the main loop) arrives as "undefined" and must not match.
const SUBAGENT = /^(?!undefined$)./

const heavySegment = (segment: string, entries: readonly string[]): boolean => {
  let words = segment.split(/\s+/).filter(w => w && !w.includes('=') && !/^\d+$/.test(w))
  while (words.length && WRAPPERS.has(words[0]!)) words.shift()
  // `python -m pytest`: the module is the tool.
  if (/^python[\d.]*$/.test(words[0] ?? '') && words[1] === '-m') words = words.slice(2)
  const name = (w: string | undefined) => w?.split('/').pop()
  const tool = words[0]
  return entries.some(entry => {
    const [want, ...need] = entry.split(/\s+/)
    // `./gradlew` matches as written, `.venv/bin/pytest` by its last part.
    const at = tool === want || name(tool) === want ? 0
      : RUNNERS.has(tool ?? '') ? words.indexOf(want!, 1) : -1
    if (at < 0) return false
    const rest = words.slice(at + 1)
    return need.every(n => rest.some(w => w === n || w.startsWith(`${n}:`)))
  })
}

/**
 * Whether a shell command starts one of `entries`: a test suite, a build.
 *
 * Only command words count, so a `grep pytest` or a heredoc that mentions
 * `make test` still runs past the limit: the agent needs them to write its
 * handoff. Heredoc bodies and quoted strings go before the split at `;`, `&`,
 * `|` and newlines.
 */
export const heavy = (command: string, entries: readonly string[]): boolean => {
  const bare = command
    .replace(/<<-?\s*["']?([\w-]+)["']?.*?^\t*\1$/gms, '')
    .replace(/'[^']*'|"[^"]*"/g, '')
  return bare.split(/[;&|\n]+/).some(s => heavySegment(s, entries))
}

export const fill = (template: string, vars: Record<string, number>): string =>
  Object.entries(vars).reduce((t, [k, v]) => t.replaceAll(`{${k}}`, String(v)), template)

export const register: Register = (on, options) => {
  // ponytail: held in memory, so a reload (a setting changed, the mod edited) restarts every clock; move to $.state if that bites.
  const roundStart = new Map<string, number>()
  const limitMs = Number(options.limit_minutes) * 60_000
  const tokenLimit = Number(options.token_limit)
  const entries = (options.heavy_commands ?? []) as readonly string[]

  // Both hooks match narrowly: a hook that may match a tool call turns off
  // moving that call to the background, so the main loop's other calls must
  // never reach one.

  // A message to a finished agent starts a new round: a fresh clock. One to a
  // running agent is a correction inside the round and keeps it. From any
  // loop, so an agent resuming its own finished child restarts the child's.
  on('tool.call', { tool: 'SendMessage' }, async ($, e, next) => {
    const to = String(e.to).replace(/ \[[^\]]*\]$/, '') // ListAgents' " [ref]"
    const matches = (await $.agent.list()).filter(a => a.id === to || a.name === to)
    // An agent the list has dropped can only be addressed by its id.
    if (!matches.length) roundStart.delete(to)
    for (const a of matches) if (FINISHED.has(a.status)) roundStart.delete(a.id)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', { agentId: SUBAGENT }, async ($, e, next) => {
    const id = String(e.agentId)
    const now = await $.clock.now()
    const start = roundStart.get(id) ?? now
    roundStart.set(id, start)
    const elapsed = now - start

    let text: string
    let refuse = false
    if (limitMs > 0 && elapsed >= limitMs) {
      text = fill(String(options.handoff), { mins: Math.floor(elapsed / 60_000) })
      refuse = true
    } else {
      // About how full the context is (the latest request's input plus
      // output), so it carries into a new round and is never reset. Only a
      // nudge: the agent may finish the run it is on and wrap up, since
      // refusing it would waste the context it built. Agents the list does
      // not name (a workflow's) get no token check.
      const tokens = tokenLimit > 0 ? (await $.agent.list()).find(a => a.id === id)?.tokenCount : undefined
      if (tokens === undefined || tokens < tokenLimit) return next(e)
      text = fill(String(options.token_handoff), { tokens })
    }

    if (refuse && e.tool === 'Bash' && heavy(e.command, entries)) return { deny: text }
    const r = await next(e)
    return r.deny === undefined ? { ...r, context: [...(r.context ?? []), text] } : r
  }).catch(($, e, next) => next(e)) // a broken clock must never block the agent
}
