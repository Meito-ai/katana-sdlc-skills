---
name: visual-pr
description: "Write a GitHub PR description that is fast to review: a visual of the change, evidence and merge danger. Use when writing an open PR's description, or after pushing to its branch."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.1/skills/engineering/pr"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Visual PR

Write the PR description so the reviewer gets the change from the top of the page: the **shape of the
change** first, then the **evidence** that it works, then the **merge danger**. Refresh it after every push.

Everything this skill writes sits in one managed block between the `katana:visual-pr` markers, stamped
with the commit SHA. `scripts/cli.mjs` in this skill's directory writes it: it replaces the block in
place, preserves every human-authored line outside the block, and validates `scripts/contract.mjs`
(sections, caps, Mermaid syntax). Read any validation error and fix the content rather than working around it.

## Modes and requirements

- **GitHub PR mode (default):** requires `gh` (`gh auth status`), an open PR for the branch (or `--pr <number>`), and local `HEAD` already pushed to that PR. Optional `--checkout <dir>` targets another repo worktree.
- **Description-only file mode (`--output <path>`):** writes or updates the visual block in a local file stamped with local `HEAD`, without needing `gh` or modifying any PR. Cannot be combined with `--pr`.
- **Node.js >= 20** (scripts are dependency-free `.mjs` files).

## Workflow

`<skill-dir>` is the directory holding this `SKILL.md`.

1. **Read the change:** inspect the diff against the merge-base and commits. On a refresh, read the current description (`gh pr view --json body`) or target file.
2. **Compose the content** following the structure below.
3. **Write the block**: save the content to a file in the system's temporary directory, and pass it:
   ```bash
   node '<skill-dir>/scripts/cli.mjs' write --input '<content.md>' [--pr <number> | --output '<path>'] [--checkout '<path>']
   ```
   Fix any contract error reported by the CLI and rerun.
4. **Refresh** after every push: derive Summary and Evidence afresh from the full diff; carry Merge Danger over unless new commits change the door or blast radius.

This skill only updates the managed block (in the PR description or `--output` file). It never commits, pushes, changes review status, or edits lines outside the block.

In Claude Code, `scripts/hook.mjs` is an optional `PostToolUse` hook on `Bash` and `PowerShell` that reminds you when a `gh pr create` or `git push` leaves the PR's stamp behind `HEAD`. `setup-katana-skills` can install it.

## Content

Write only these three sections, in this order, with these headings. The CLI adds the markers and stamp. Keep prose concise and use the repo's domain vocabulary.

```markdown
## Summary

<one visual, beside a line or two of text>

## Evidence

- **Before:** <screenshot, output or failing test run>
  **After:** <screenshot, output or passing test run>

## Merge Danger

**Door:** two-way

<optional: why>

**Blast Radius:** <one word>

<optional: what could break>
```

Caps: 100 lines and 12 KiB for the whole block, 50 lines for Summary. Put extra detail inside `<details><summary>…</summary>`.

### Summary

Show the **delta**: before and after in one view.

| The change is in | Show |
|---|---|
| logic, a branch, a guard, an ordering | pseudocode as a `diff` |
| runtime control flow | a call tree, as a `diff` when the shape already exists |
| interaction order, a participant added or removed | Mermaid `sequenceDiagram`, changes marked with `Note over` |
| a lifecycle state or transition | Mermaid `stateDiagram-v2` |
| UI structure | a component tree showing relevant state and boundaries |
| file responsibility, refactor, rename | a shallow file tree as a `diff` |
| mostly new code | the target block when its exact shape matters |

- Use **real names** from the diff (never `Service A -> Service B`).
- Prefer **one visual** beside brief text.
- **Nothing to draw** (typo, version bump, config tweak): write `_No visual: <specific checkable reason>._`.
- **Mermaid:** the first line inside a `mermaid` fence must be one of `sequenceDiagram`, `stateDiagram-v2`, `stateDiagram`, `flowchart`, `graph`, `classDiagram`, `erDiagram`.

### Evidence

Concrete before-and-after proof: screenshot for UI changes when attachable, or failing-then-passing tests and command output.

### Merge Danger

- **Door:** `two-way` when a revert restores the previous state cleanly; `one-way` for destructive migrations, deleted data, published releases/tags, or external breaking changes.
- **Blast Radius:** one word for failure reach, followed by what could break (consumers, layout, data, CI).
