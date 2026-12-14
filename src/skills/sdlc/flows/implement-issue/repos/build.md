# Building across repos

Applies in a factory repo once [scope.md](../scope.md) has revised the issue. It takes the place of
steps 3, 4, 6 and 7 for the issue's targets; step 5 settles the design first, and the
[SKILL.md](../SKILL.md) bindings apply. The home checkout keeps its branch, and its own commands never run
for a target. Each target uses the branch name step 3 picks.

## 1. Bind each target

Fetch each target (`git -C <Path> fetch`) so its default branch is current. Write the revised issue
and `workspace` to a temporary directory outside every repo (`mktemp -d`) and run `node <skill-dir>/scripts/targets.mjs prepare --workspace <tmp>/workspace.md --scope <tmp>/issue.md --branch <branch>`,
adding `--base <repo>=<ref>` for a target stacked on a blocker branch in that repo. Remove the directory.

- Exit 1 prints `blocked`. A `scope differs` result lists `differences`: revise the issue per scope.md
  and rerun. Any other result stops the run with `blocked: <that text>`: an unavailable target, or `no
  implementation target` when the item changes no linked repo. The home checkout never stands in for a
  target.
- Exit 0 prints each target's `worktree`, `base`, `baseSha` and `branch`: keep them as `targets`. A
  bare-clone target's worktree sits in its container; a plain clone's sits beside it, in
  `<Path>.worktrees/<branch>`, and the clone itself keeps its branch. When a container holds a
  `.code-workspace` file and `bare-clone-workflow` is installed, register each new worktree there per
  that skill.

The script reuses prepared worktrees, so a resumed pickup reruns it and continues where it stopped.

## 2. Commands per target

Take each target's `checks` (lint, typecheck, build, test and single-test) and `mutation` from its
`Commands:` in `workspace`. When a required kind is missing, infer it from that repo's CI and manifests
per [repo-facts.md](../repo-facts.md) and confirm the set with the Engineer. Keep the confirmed commands in
context for this run; neither the target nor the home records them, so a resumed run confirms again.

## 3. Build each target

A target whose change uses another target's new interface (per the approved design's key interfaces
and coupling) builds after that one; independent targets may build at once, each in its own sub-agent.
For each, run `build-issue` with `checkout=<worktree>`, `repo=<name>`, its `checks`, `standards` (the
header's `Standards` plus the repo's `Instructions` and `Standards`), `adrs` (the header's plus the
repo's), `adr-conventions` when the repo keeps ADRs, `approved-adrs` the scope's ADRs column assigns to
that repo, `issue`, `prd`, `design`, `base=<baseSha>`, `decisions`, `output=<run>/<repo>/build-0.md`,
and no `knowledge-base` or `verification-map`, so the home stays unchanged; an approved ADR the home
owns goes into the report for the Engineer. On `decision needed`, use step 6's route. A target left
with no commit ahead of its base joins the unchanged repos.

## 4. Check each target

For each changed target, run `verify-change` with `checkout=<worktree>`, `repo`, `checks`, `mutation`
(when found), `base=<baseSha>`, `checks-report=<run>/<repo>/build-0.md`,
`output=<run>/<repo>/checks-0.md`, and no `verification-map` or evidence. Independent targets may run at once.

## 5. Update the product map

Only when `workspace`'s `Map` is not `none`; `<map>` is that path relative to the home checkout.
Run `node <skill-dir>/scripts/home-map.mjs open --home <home Checkout> --branch <branch>`: it prints a
detached home `worktree` outside every checkout (at the branch when a resumed run made one) and its
`dir`. There, run `build-issue` with `checkout=<worktree>`, `repo=<home>`,
`verification-map` set to `<worktree>/<map>`, `code-diffs` holding one `<repo>@<baseSha>..<head>: <worktree>`
line per changed target, `checks` set to `node <build-issue dir>/scripts/check-pack-index.mjs
<worktree>/<map>`, `issue`, `prd`, `design`, `decisions` and `output=<run>/home/build-0.md`. Then run
`node <skill-dir>/scripts/home-map.mjs close --dir <dir> --map <map>`. `map: changed` names the home
branch holding the map-only commit; `unchanged` leaves the home's history and branches as they were.
Keep `base` and `candidate`. Run `close` whatever `build-issue` ends with, so the worktree goes and a
map commit already made survives on the branch for a resumed run; then a `blocked` result from any of
these stops the run with it.

## 6. Hand off

Compose the build handoff: pipe
`{item, changed: [{repo, worktree, base, report, mutation?}], unchanged: [{repo, checkout} | {repo, unavailable}], map?}`
to `node <verify-change dir>/scripts/handoff.mjs compose`, with `item` the issue key, each changed
target with `baseSha` as `base`, its checks report and its `mutation` command when it has one, each
`dependency` in `workspace` as unchanged, by its checkout or its `Available` reason, and, after step 5,
`map: {repo: <home>, checkout: <home Checkout>, path: <map>, base, candidate}`.
Write it to `<run>/handoff-0.md` and run
`node <verify-change dir>/scripts/handoff.mjs check --handoff <run>/handoff-0.md --checkout <repo>=<path>`,
with one `--checkout` per target worktree and available dependency checkout. On a reject,
rerun that repo's `build-issue` with `verification=<run>/<repo>/checks-0.md`, then its check, the
compose and the check once more. A second reject stops the run with the handoff and its problems.

## 7. Verify the combined product

Read `node <skill-dir>/scripts/rounds.mjs status <run>` and resume an active round. Otherwise start
round 0 with `node <skill-dir>/scripts/rounds.mjs begin <run> 0 <repo>=<head>...`, one pin per changed
repo at its handoff head. Hand the verification to a fresh sub-agent given only the handoff, its
reports, the issue, the PRD and `decisions`, as another worker would get them. It resolves its own bindings and runs
`node <verify-change dir>/scripts/handoff.mjs resolve --handoff <run>/handoff-0.md --workspace <bindings>`;
a reject sends the named repo back to step 6's rerun. It adds a detached home worktree outside every
checkout at the map candidate (`git -C <home> worktree add --detach <tmp>/home <candidate>`; with no
map, at the home's HEAD) and runs `verify-change` there with `mode=e2e-only`, the `handoff`, the
printed `participants`, `criteria` (the issue's), `approvals` (issue, PRD and ADRs),
`output=<run>/integrated-0.md` and `evidence=<run>/evidence-0/`, and no `verification-map` (the
handoff names the map), then removes the worktree.

## 8. Review and publish

Continue with [publish.md](publish.md): it reviews the combined change on the same fresh sub-agent,
routes any fix cycle back to the owning repos, and opens the linked PRs. This flow runs no steps 8 and
9 for the targets. A fix cycle `<n>` reruns the steps publish.md step 3 names, with `<n>` in place of
`0` in every path.
