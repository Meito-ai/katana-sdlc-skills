# The bare-clone layout

Read this when `bare-clone-workflow` is picked. The bootstrap applies either way; the conversion only
when the repo is not a bare clone yet (`git worktree list` does not start with a line ending in
`(bare)`).

## Step 1: explore

- **Layout** (not yet bare): classify `git status --porcelain`. Untracked files (`??`) never block, since the
  conversion inventories and restores them. A tracked change blocks unless it is **install residue**: a
  change to `apm.yml`, `apm.lock.yaml` or `.gitignore`, which is what adding setup and running
  `apm install` leaves behind.
- **Bootstrap signals**: lockfiles and manifests (`pnpm-lock.yaml`, `package-lock.json`, `uv.lock`,
  `poetry.lock`, `go.mod`, `Cargo.toml`, `Gemfile.lock`, `Makefile`), setup sections of `README.md` /
  `CONTRIBUTING.md`, ignored files a fresh worktree would lack
  (`git ls-files --others --ignored --exclude-standard --directory`: `.env`, local config), and
  symlinks: the tracked ones (mode `120000` in `git ls-files -s`) and any among those ignored files. Each is
  a symlink candidate.
- **Editor**: `.vscode/`, `.cursor/`, or an existing `*.code-workspace`.

## Step 2: questions

- **Conversion** (not yet bare). Recommend converting to the bare-clone layout now: the wiring describes
  it. Conversion moves every file, so get an explicit yes. A tracked change other than install residue
  blocks it: name the files so the user commits or discards them first.
- **Workspace file** (converting). Recommend yes for VS Code or Cursor, else no.
- **Bootstrap**. Propose the install command, files copied from a sibling worktree, and a verify command
  (build or test) from the signals. Per file, propose copy or symlink (symlink for a symlink candidate),
  with any copy condition the user names.

Read every file in this skill folder before step 4: conversion moves this folder with the repo.

## Step 4: convert

Follow `bare-clone-workflow`'s `reference.md`. When that skill is not deployed yet, fetch it without
touching the repo: in a scratch directory outside it, write an `apm.yml` whose one dependency is
`Meito-ai/katana-sdlc-skills/src/skills/sdlc/workspace/bare-clone-workflow` at setup's ref (targets:
`agent-skills`), run `apm install`, and use `.agents/skills/bare-clone-workflow/` there.

Pass each install-residue file as `--carry <path>`, so it arrives in the new worktree uncommitted for the
user to review, and `--no-workspace` when the user did not want the workspace file. The conversion moves
this skill too, so first give the user the command that finds the way back from any session:
`node '<repo-root>/.bare-conversion/convert.mjs' status '<repo-root>'`. Bootstrap and verify with the commands
confirmed in step 2, then offer `finish` before step 5, whose edits it would report as changed files.

If a `.bare-conversion` folder is already there, an earlier run was interrupted: continue it or roll it
back as `reference.md` describes, and only then go on with setup.

From here on, address every file by absolute path inside `<container>/<default-branch>/`.

Done when `git worktree list` starts with a `(bare)` line, `git status` in the new worktree shows the
same residue changes as before the conversion, and the verify command passed there.

## Step 7: report

The new worktree path, and that the session must be restarted there, since the old directory is now the
container. If the backup is still there, where it is and the `finish` and `rollback` commands.
