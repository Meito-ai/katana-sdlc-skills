# Auditing another repository (`repo`)

Run in a factory repo without `repo`, `plan` ends `blocked: missing repo` and prints one line per child
the factory repo records under `## Other Repos` (its `AGENTS.md` block and the area files it links):
the `repo` path to pass, and whether that child has a pack at its remote default branch, has none, or
is not on disk. Copy those lines into the report: the caller picks one child per call.

Read in step 1 of [SKILL.md](SKILL.md) when `repo` was passed, typically a child repo named under a
factory repo's `## Other Repos`. The pack lives in that repository, never in the factory repo, so its
expectations and its code share one history. The repository's own checkouts may hold someone's work:
the audit neither reads nor changes them, and works in worktrees of its own instead.

## Step 1: open the audit worktree

```bash
node <skill-dir>/scripts/audit-plan.mjs open --repo <repo> [--ref <ref>] [--branch <branch>]
```

Without `ref`, it fetches `origin` and audits the remote default branch. The JSON pins `repo`, `ref`,
`head` (the audited commit), `branch` (the new branch a repair lands on), `worktree` (a detached,
clean worktree at `head` under `$TMPDIR`) and `fetched` (`false` when the fetch failed: the report
says the audit ran on the last fetched state). A nonzero exit prints `blocked: <reason>`: report it and
end with that line.

Run `plan` and every later step from `worktree`. It is a checkout of `head` and nothing else, so the
clean-checkout check holds by construction, and the `Verification:` line is read from `head`.

## Step 7: the candidate and the landing

Open the candidate from `worktree` (`git worktree add --detach "$TMPDIR/<unique name>" <head>` works
there, since both share the repository). Land from `worktree`, adding `--ref <ref> --branch <branch>`
to `land`. After the same scope and proof checks, `land` confirms `ref` still points at `head` and that
`branch` is free, then creates `branch` at the candidate commit. No checkout moves: the repair is one
commit on `ref`, on a branch for the caller to push and open as a pull request in that repository.

## Step 8: report and clean up

Fill the report header's `Repository:`, `Ref:` and `Branch:` lines ([report.md](report.md)).
Remove the audit worktree and the candidate worktree with `git worktree remove` whatever the result.
