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
- **Refresh hook** (the team uses Claude Code). Recommend yes: model invocation reliably covers opening
  a PR but not refreshing it after a later push, and the hook reminds the agent whenever a push leaves
  the description's stamp behind `HEAD`. Other agents ignore the file.

## Step 6: wire

**Write the PR workflow line** if the user wanted it; remove it when `visual-pr` was unselected.

**Write the refresh hook** if the user wanted it: add this entry to the `hooks.PostToolUse` array of
`.claude/settings.json`, creating the file or the array when missing and keeping every other setting
and hook. Remove the entry when `visual-pr` was unselected or the user declined the hook.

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
