# visual-pr

Read this when `visual-pr` is picked or installed. It is unavailable off GitHub ([skills.md](skills.md)).

## Step 1: explore

- **Tooling**: `gh auth status`.
- **Claude Code settings**: `.claude/settings.json`, and whether its `PostToolUse` hooks already run
  `visual-pr/scripts/hook.mjs`.
- **PR workflow doc**: a doc describing how PRs are opened here, e.g. `CONTRIBUTING.md` or
  `docs/**/development*.md`.

## Step 2: questions

- When `visual-pr` is picked but `gh` failed its check, say so and ask whether to install it anyway.
- **PR workflow line** (a PR workflow doc found). Recommend adding one line to it: open the PR, then
  write its description with `visual-pr` (on an existing PR or via `--output <file>`),
  and refresh it after each push.
- **Refresh hook** (the team uses Claude Code). Recommend yes: agents rarely refresh a description after
  a later push; the hook reminds them when its stamp falls behind `HEAD`.

## Step 6: wire

**Write the PR workflow line** if the user wanted it; remove it when `visual-pr` was unselected.

**Write the refresh hook** if wanted: one entry in `hooks.PostToolUse` of `.claude/settings.json`, creating
what is missing and keeping every other setting. A hook that already runs `visual-pr/scripts/hook.mjs` is
this one, perhaps from an older release: update its matcher, `command` and `args` in place and keep its
other options. When other hooks share its entry, move it to its own, so that their matcher stays. Remove it
when unselected or declined.

```json
{
  "matcher": "Bash|PowerShell",
  "hooks": [
    {
      "type": "command",
      "command": "node",
      "args": [
        "-e",
        "import(require('url').pathToFileURL(process.argv[1])).catch(() => {})",
        "${CLAUDE_PROJECT_DIR}/.claude/skills/visual-pr/scripts/hook.mjs"
      ],
      "timeout": 15
    }
  ]
}
```

Claude Code starts it without a shell, so it is the same on every system, and silent where the skill is not
installed.

Done when `.claude/settings.json` is valid JSON and runs the refresh hook once when the user wanted it, else
never.
