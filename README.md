# jg-cc-plugins

Claude Code plugins (mods).

| Plugin | What it does |
|---|---|
| [compaiku](plugins/compaiku) | `/compaiku [instructions]`: compact the conversation with Haiku, keeping your model and effort |
| [shellwatch](plugins/shellwatch) | Every 5 minutes, asks Haiku whether this session's long-running shells are stuck and hands the stuck ones to Claude |
| [agent-clock](plugins/agent-clock) | Makes a subagent hand back once it passes a time or context-size limit: refuses its test and build runs, tells it to stop, and tells the parent to continue in a fresh agent |
| [subagent-therapist](plugins/subagent-therapist) | Every few actions, Haiku reviews a subagent's progress and, when there is something constructive to say, sends it a short milestone note or, if it is stuck, suggests asking the main agent for advice |

## Install

At the prompt of a terminal session:

```
/plugin install <plugin> --marketplace jakubgajski/jg-cc-plugins
```

From a shell:

```
claude plugin install <plugin> --marketplace jakubgajski/jg-cc-plugins
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with `jakubgajski/jg-cc-plugins`, then Add plugin.
