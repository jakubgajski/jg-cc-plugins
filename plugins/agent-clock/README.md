# agent-clock

A time limit written into a subagent's brief is a suggestion: an agent fixing a flaky test keeps starting one more full run. agent-clock enforces it.

- **Time limit.** Past it, a subagent's test and build runs are refused, and every other tool result tells it to stop and reply with a handoff: what is done, what is left, where it got stuck, which files are half-finished. Reads, edits and git still work, so it can wrap up.
- **Context limit** (off by default). Past it, every tool result nudges the subagent to finish the step it is on and hand back. Nothing is refused: it is a gentle wrap-up, not a stop.

The clock is per round, starting at the subagent's first tool call. A message to a subagent that has finished (from the main session, or from an agent resuming its own child) starts a new round and restarts its clock; a message to one still running is a correction and keeps it. The context limit measures about how full the agent's context is (its latest request's input plus output), so a new round does not reset it: an agent resumed past it is nudged at once, and a fresh agent is the better choice.

**The parent is told where the rest goes.** A note is added to the report of an agent the clock stopped. The note comes from the hook, so it doesn't depend on the agent's own final message.

- **Context limit: firm.** The parent is told to give the remaining work to a new agent, briefed from the report. A message to that agent once it has finished is refused: it would be nudged straight away.
- **Time limit: advice.** The parent is told to prefer a new agent, and to pick a stronger model if the report shows the agent was struggling rather than waiting on slow runs. A resume is still allowed. It starts a new round, and the note goes with the old one.

The main session is never limited, and keeps moving its running calls to the background. A subagent loses that move: a hook on its calls is what attaches the message. A tool already running is not interrupted: the agent reads the message when it returns.

## Options

Set in `/config`, or per project in `.claude/settings.json` under `pluginConfigs["agent-clock@jg-cc-plugins"].options`.

| Option           | Default | |
|------------------|---------|---|
| `limit_minutes`  | `50`    | Minutes per round. `0` turns it off. |
| `token_limit`    | `0`     | Context size in tokens. `0` turns it off. |
| `heavy_commands` | `pytest`, `vitest`, `jest`, `playwright test`, `npm`/`pnpm`/`yarn` `test` and `build`, `bun test`, `make test`/`build`, `cargo test`/`build`, `go test`/`build`, `mvn`, `gradle`, `./gradlew`, `tox`, `nox` | Refused past the time limit. Each entry is a tool, then words its command line must hold; `pnpm test` also matches `pnpm test:e2e`. A path to the tool (`.venv/bin/pytest`), `python -m <tool>`, a package manager running it (`pnpm exec vitest`) and wrappers such as `timeout`, `uv run` and `npx` are seen through; a `grep pytest` or a heredoc mentioning `make test` is not a run. |
| `handoff`        | stop and reply with a handoff | Message past the time limit; `{mins}` becomes the minutes elapsed. |
| `token_handoff`  | finish the step, start nothing new, reply with a handoff | Message past the context limit; `{tokens}` becomes the context size. |
| `time_report_note`  | prefer a fresh agent, a stronger model if it struggled | Added to the parent's copy of a report after a time hand-off; `{mins}` as above. |
| `token_report_note` | continue in a fresh agent; this one cannot be resumed | Added to the parent's copy of a report after a context hand-off, and the reason a message to that agent is refused; `{tokens}` as above. |

## Install

```
/plugin install agent-clock --marketplace jakubgajski/jg-cc-plugins
```

From a shell: `claude plugin install agent-clock --marketplace jakubgajski/jg-cc-plugins`
