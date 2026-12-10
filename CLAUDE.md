# jg-cc-plugins

A marketplace of Claude Code plugins (mods), one per folder in `plugins/`, listed in `.claude-plugin/marketplace.json` and the README table.

- **Bump the version** in `plugins/<name>/.claude-plugin/plugin.json` with every change to a plugin, or installs won't pick it up. Behaviour change or new option: minor; fix: patch.
- Run a plugin's tests with `claude plugin test plugins/<name>`.
