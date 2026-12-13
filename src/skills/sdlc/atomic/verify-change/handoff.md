# Build handoff across repos

A work item that changes several repos gets one scripted report per changed repo, each from a
combined call with its own `checkout`, `repo` and `output`. The caller joins them into one build
handoff, which a receiving worker checks before treating the build as clean and passing.

## Compose

```bash
node <skill-dir>/scripts/handoff.mjs compose < handoff-input.json > handoff.md
```

The input names each changed repo's worktree, base ref and report (and its `mutation` command when one
is configured), and each participating repo the item left unchanged, by checkout or by why it is
unavailable:

```json
{
  "item": "SHOP-12",
  "changed": [{ "repo": "shop-web", "worktree": "/abs/shop-web/feat-x", "base": "origin/main", "report": "/abs/run/shop-web/checks-0.md" }],
  "unchanged": [{ "repo": "payments", "checkout": "/abs/payments" }, { "repo": "ledger", "unavailable": "not on disk" }]
}
```

It reads each worktree as it stands and writes:

```markdown
# Build handoff

Item: SHOP-12
Outcome: pass

## Changed repos

| Repo | Base | Head | Status | Mutation | Report |
|---|---|---|---|---|---|
| shop-web | <merge-base sha> | <head sha> | pass | not configured | `/abs/run/shop-web/checks-0.md` |

## Unchanged repos

| Repo | Revision |
|---|---|
| payments | <head sha> |
| ledger | unavailable: not on disk |

## Checks

| Repo | Command | Exit | Result |
|---|---|---|---|
| shop-web | `npm test` | 0 | pass |
```

`Status` is `pass` only when the report's `Worktree:` is that worktree, its `Repo:` (when present)
names the repo, its `Commit:` is the worktree's HEAD, the worktree is clean, `Checks left changes:
none`, every command passed, and any mutation run completed with the configured command (`fail:
mutation not run` when a configured one did not). Otherwise it names the first fault:
`wrong checkout: ran in <path>`, `stale: report at <sha>`, `dirty: <files>` or `fail: <commands>`.
`Outcome: pass` needs every changed repo to pass.

## Check

```bash
node <skill-dir>/scripts/handoff.mjs check --handoff handoff.md [--checkout <repo>=<path> ...]
```

Prints `{"outcome":"pass","problems":[]}`, or exits 1 with `"outcome":"reject"` and one
`{repo, reason}` per fault. Pass each local checkout the worker will use: one at another revision
than the handoff's head or revision, or with uncommitted changes, is a fault. Paths are local:
another worker resolves its own checkouts and passes those, keeping only the repo names and SHAs.
