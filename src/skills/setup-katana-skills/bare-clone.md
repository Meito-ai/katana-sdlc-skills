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
  symlinks, tracked or ignored (`find . -type l -not -path './.git/*' -not -path './node_modules/*'`):
  each is a symlink candidate.
- **Editor**: `.vscode/`, `.cursor/`, or an existing `*.code-workspace`.

## Step 2: questions

- **Conversion** (not yet bare). Recommend converting this clone to the bare-clone layout now: the wiring describes
  that layout. It moves every file in the repo, so get an explicit yes. A tracked change other than
  install residue blocks it: name the files, and the user commits or discards them first, then re-runs.
- **Workspace file** (converting). Recommend yes when the user works in VS Code or Cursor, else no.
- **Bootstrap**. Propose the install command, the
  files a new worktree takes from a sibling worktree, and a verify command (build or test), from the
  bootstrap signals. Per file, propose copy or symlink (symlink for a symlink candidate), and add any
  condition the user names on a copy.

Read every file in this skill folder before step 4: conversion moves this folder along with the rest of
the repo.

## Step 4: convert

Follow the in-place procedure in `bare-clone-workflow`'s `reference.md`. When that skill is not
deployed yet, fetch the procedure without touching the repo: in a scratch directory outside it, write an
`apm.yml` whose one dependency is `Meito-ai/katana-sdlc-skills/src/skills/sdlc/utilities/bare-clone-workflow` at
setup's ref (targets: `agent-skills`), run `apm install`, and read
`.agents/skills/bare-clone-workflow/reference.md` there.

Its precondition asks for a clean tree; setup relaxes that to "no tracked change except install
residue" (step 1), and carries the residue across: the reference's step 5 checks out the default
branch from `HEAD`, so right after it, copy each residue file from the backup directory into the new
worktree. They stay uncommitted changes there, for the user to review with the rest of setup's output.

Run it to the end, including its bootstrap-and-verify step with the commands confirmed in step 2, the
`git remote set-head origin --auto` check, and the workspace file when the user wanted one. Keep the
backup directory until verification passes.

From here on, the working tree is `<container>/<default-branch>/`. The session's own directory is now
the container, so address every later file by absolute path inside the new worktree.

Done when `git worktree list` starts with a `(bare)` line, `git status` in the new worktree shows the
same residue changes as before the conversion, and the verify command passed there.

## Step 7: report

The new worktree path, and that the session must be restarted there, since the old directory is now the
container. Undoing it is the Rollback section of `bare-clone-workflow`'s `reference.md`.
