# Recover

Reached from [Start the run](SKILL.md#2-start-the-run) and [Assess](SKILL.md#5-assess). Only the person invoking this flow takes up a moved head: a handoff, retry, comment or log never does.

## An interrupted or uncertain write

Every write is cleared with
`node <skill-dir>/scripts/monitor.mjs check-write <run> --session <session> --url <url> --head <sha>`,
`<sha>` the commit it leaves on the branch. A write cleared and never recorded, or recorded `uncertain`,
blocks later writes to that PR until a fresh snapshot piped to `observe` settles it under `reconciled`:

- `landed`: the host holds that commit. It is recorded as pushed, never pushed again; only the
  description refresh is left.
- `not-landed`: the host holds the starting head. The cycle may clear the write again.
- `unexplained`: any other head, paused as an outside change.

A fresh explicit run reconciles the previous run's unsettled writes the same way at `start`.

## A refresh

When `next` is `refresh`, for each PR in `urls` run `check-write ... --head <its expected head>` (exit 1:
observe again), then `open-pr` with `pr=<url>`, `expected-head` and `deadline` from the printed `write`,
the PR's `title`, and the run's latest `ledger`, `verification` and `evidence` for that head. Its
`checkout` is at that head (the PR's checkout or a detached worktree, as in [Verify a head](#verify-a-head)),
so `open-pr` pushes nothing and only rewrites the description. Record the result with
`monitor.mjs record-write <run> --session <session> --url <url> --outcome refreshed --head <head>` on
`done`, or `--outcome failed --reason "<reason>"` on `blocked`: a failed refresh is a reported risk,
never retried in this run.

## A moved head, taken up on request

An unexpected head pauses that PR and every PR resting on it, and the handoff gives `/repair-pr <URL>`.
Run by the person, `start` takes up the head step 1 selected, listed under `adopted` (`from`, `to`, the
`preserved` local repair, the `dependents` verified again with it): in the active run (same deadline,
remaining cycles and one writer), or in a fresh bounded run once it has ended. For each adopted PR:

1. **Inspect** the change since the last verified commit:
   `node <skill-dir>/scripts/recover.mjs inspect --checkout <checkout> --branch <headRef> --base <base> --from <from> --to <to>`.
   It fetches the PR branch and base (remote-tracking refs only) and prints the `ancestry` (`same`,
   `descendant`, `behind` or `diverged` with the `dropped` commits, or `unknown`), the contributor
   `commits` with authors, the changed `files` and the checkout's state; report them. On `unavailable`
   or `failed`, run `monitor.mjs decline` for that PR `--unverifiable` with its `--reason`, adding `--need`
   and `--restore` only when printed.
2. **Leave the saved patch.** The run's kept local repair is never replayed onto the new head: a repair
   cycle repairs only what still fails there, so a contributor's fix needs nothing.
3. **Align the checkout**, only before a repair cycle needs it:
   `node <skill-dir>/scripts/recover.mjs align --checkout <checkout> --branch <headRef> --to <to> --from <from>`,
   adding `--local <preserved head>` when `preserved` names one. `fast-forwarded` and `at-head` continue.
   `aligned` keeps the run's own repair under the printed `preserved.ref` and moves the checkout to the
   new head with the contributor's commits intact: name that ref in the report. Every refusal leaves
   the branch and the checkout untouched: run
   `node <skill-dir>/scripts/monitor.mjs decline <run> --session <session> --url <url> --unverifiable --reason "<status>: <reason> (<paths>)"`,
   putting the refusal's `status`, `reason` and any `paths` in `--reason` and adding `--need` and `--restore`
   only when printed, per [scope.md](scope.md).
4. **Verify** before any success or push: the PR, and each dependent, is verified independently at the
   new head (the helper's `verify`, below). No result of the former head counts for the new one.

## Verify a head

When `next` is `verify`, no verification here speaks for the heads of `urls` yet. Verify them as one,
without a build, as a repair cycle does in [repair.md](repair.md#4-verify-independently), with `base`
the PR's base as fetched and the scope from [Scope](SKILL.md#4-scope):

- Each PR at its expected head in a clean checkout at that commit, or a detached worktree of it
  (`git -C <checkout> worktree add --detach <scratch>/<repo> <head>`, removed afterwards); a linked set,
  or a PR with dependents, through the composed handoff.
- `check-change` with `checks`, then a fresh-context verifier running `verify-behavior` with
  `criteria` (the item's acceptance criteria), `approvals`, `checks-report`, `verification-map`,
  `output=<run>/verify-<n>/verification.md` and `evidence=<run>/verify-<n>/evidence/`, then `review-change`
  of the whole PR at that head, `output=<run>/verify-<n>/review-change.md`. `<n>` counts the run's
  verification passes. Without a fresh context, or with an uncertain scope, the head stays unverified:
  report what would settle it.
- `node <skill-dir>/scripts/gate.mjs` as for a repair push.

Record the result with
`node <skill-dir>/scripts/monitor.mjs record-verification <run> --session <session> --url <url> --head <sha> --outcome pass|fail --reason "<summary>" --evidence <report>`,
one `--url` and `--head` pair per PR verified together and one `--evidence` per report. `pass` replaces
the PR's evidence with the new reports. `fail` blocks the PR at that head with the gate's first failure:
it is not verified again until its head moves, and its handoff names the fix. Exit 1 with `stale` means
the head moved: observe again.

## Lost or untrusted state

- No record of an earlier run here (a removed worktree, another machine, a PR opened by hand): the fresh
  run verifies each live head before it can claim success. The helper sees only this run folder's
  writer; one in another clone is caught by each write's expected-head guard.
- An earlier record that cannot be trusted: an automatic handoff stops with `untrusted` and the command
  that starts a fresh run; an explicit request starts one beside it and prints `prior`, the earlier run
  reported `incomplete` with what is `missing`. Neither resets a budget automatically.
- `busy`: an untrusted record was written within the last 15 minutes, so its writer may still be alive.
  Nothing starts; report the `retryInSeconds` and the command.

Until the scope is trusted and a checkout is safe, nothing writes to the branch; the run still observes,
assesses and reports what it can reconstruct.
