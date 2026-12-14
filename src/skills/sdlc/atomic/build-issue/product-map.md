# Reconciling a product map with code diffs

With `code-diffs`, the run brings the product map at `verification-map`
([pack-contract.md](pack-contract.md#product-maps)) into line with code that other builds committed in
the repos it spans. `checkout` is a worktree of the repo that keeps the map; the run writes no code,
test or ADR.

- **Inputs.** `code-diffs` is inline text or a file path, one `<repo>@<base>..<head>: <path>` line per
  changed code repo, `path` being any local clone or worktree that holds both revisions. Without
  `verification-map`, end `blocked: missing verification-map`. `checks` holds the commands that check
  the map's repo, or the index checker alone.
- **Steps.** Run step 1 and skip steps 2 and 3. For step 4, run
  `node <skill-dir>/scripts/code-diffs.mjs --map <verification-map> --diffs <code-diffs>`. On a nonzero
  exit, end with the line it prints: `blocked: code-diffs is malformed`, `blocked: unknown repository
  <name>` (absent from the map's `## Repositories`) or `blocked: missing code diff <repo>: <why>`.
  Otherwise update the map per [pack-updates.md](pack-updates.md), all repos at once: its `touched`
  features are the touched ones, and `changed` lists every changed file as `<repo>:<path>`. Read a
  repo's changes with `git -C <path> diff <base> <head>`, and qualify each new source path and shared
  dependency by its repo. Then run step 5.
- **Nothing to update.** When nothing is touched and the diffs add no user-facing feature, commit
  nothing, so the caller leaves the map's history and branches unchanged.
- **Report.** `Criteria: none (map-only run)`, the map commit under **Commits** and **Docs** (or
  `none`), and `Commit:` the checkout's HEAD.
