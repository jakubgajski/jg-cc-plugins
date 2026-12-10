# subagent-therapist

A long-running subagent gets no feedback until it ends. subagent-therapist gives it milestone notes, and a nudge to ask for help, on the way.

After every N tool calls of a subagent (default 10), Haiku (medium effort) reads the subagent's task and its latest actions, plus the notes it already sent, and decides:

- **Something constructive is true** (a part finished, a failure recovered, clearly on track): it writes one or two sentences, e.g. "You have found the failing parser case and fixed it; the tests for the lexer remain." The note is appended to the tool result the subagent reads next.
- **It looks stuck** (looping, repeating a failing action): it says so kindly and suggests asking the main agent for advice, e.g. "I can see you are struggling. Feel free to stop and report what you tried, so the main agent can advise."
- **Nothing to say** (just started, nothing notable): it stays silent, and the subagent loses nothing but a few hundred tokens of Haiku's.

A read-only subagent (Explore, Plan, claude-code-guide, web-fetch) is told about what it found, never nudged to edit or fix anything.

Every note ends on an encouraging line. Notes never repeat an earlier one. The main session is not coached. A failed Haiku call never blocks the agent.

## Options

Set in `/config`, or per project in `.claude/settings.json` under `pluginConfigs["subagent-therapist@jg-cc-plugins"].options`.

| Option   | Default | |
|----------|---------|---|
| `every`  | `10`    | Review after every N tool calls of a subagent. `0` turns it off. |
| `window` | `12`    | How many latest actions Haiku sees. |
| `model`  | `haiku` | The model that writes the notes. |

## Install

```
/plugin install subagent-therapist --marketplace jakubgajski/jg-cc-plugins
```
