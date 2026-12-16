# visual-pr

Read this when `visual-pr` is picked or installed. It is unavailable off GitHub ([skills.md](skills.md)).

## Step 1: explore

- **Tooling**: `node --version` (>= 20) and `gh auth status`.
- **Claude Code settings**: `.claude/settings.json`, and whether its `PostToolUse` hooks already run
  `visual-pr/scripts/hook.mjs`.
- **PR workflow doc**: a doc describing how PRs are opened here, e.g. `CONTRIBUTING.md` or
  `docs/**/development*.md`.

## Step 2: questions

- When `visual-pr` is picked but `node` or `gh` failed its check, say which and ask whether to install
  it anyway.
- **PR workflow line** (a PR workflow doc found). Recommend adding one line to it: open the PR, then
  write its description with `visual-pr` (it needs the PR to exist and a run directory to write to),
  and refresh it after each push.
- **Refresh hook** (the team uses Claude Code). Recommend yes: agents reliably describe a new PR but
  not refresh it after a later push; the hook reminds them when the stamp falls behind `HEAD`.

## Step 6: wire

**Write the PR workflow line** if the user wanted it; remove it when `visual-pr` was unselected.

**Write the refresh hook** if wanted: add this entry to `hooks.PostToolUse` in `.claude/settings.json`,
creating what is missing and keeping every other setting; remove it when unselected or declined.

```json
{
  "matcher": "Bash",
  "hooks": [
    {
      "type": "command",
      "command": "f=\"$CLAUDE_PROJECT_DIR/.claude/skills/visual-pr/scripts/hook.mjs\"; [ -f \"$f\" ] && node \"$f\" || true",
      "timeout": 15
    }
  ]
}
```

Done when `.claude/settings.json` runs the refresh hook exactly when the user wanted it
(`jq empty .claude/settings.json` passes).
