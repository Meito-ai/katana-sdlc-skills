# Building across repos

Applies in a factory repo once [scope.md](scope.md) has revised the issue. It takes the place of
steps 3, 4, 6 and 7 for the issue's targets; step 5 settles the design first, and the
[SKILL.md](SKILL.md) bindings apply. The home checkout keeps its branch, and its own commands never run
for a target. Each target uses the branch name step 3 picks.

## 1. Bind each target

Write the revised issue and `workspace` to a temporary directory outside every repo (`mktemp -d`)
and run `node <skill-dir>/scripts/targets.mjs prepare --workspace <tmp>/workspace.md --scope <tmp>/issue.md --branch <branch>`,
adding `--base <repo>=<ref>` for a target stacked on a blocker branch in that repo. Remove the directory.

- Exit 1 prints `blocked`. A `scope differs` result lists `differences`: revise the issue per scope.md
  and rerun. Any other result, such as an unavailable target, stops the run with `blocked: <that text>`.
  The home checkout never stands in for a target.
- Exit 0 prints each target's `worktree`, `base`, `baseSha` and `branch`: keep them as `targets`. When a
  bare-clone container holds a `.code-workspace` file and `bare-clone-workflow` is installed, register
  each new worktree there per that skill.

The script reuses prepared worktrees, so a resumed pickup reruns it and continues where it stopped.

## 2. Commands per target

Take each target's `checks` (lint, typecheck, build, test and single-test) and `mutation` from its
`Commands:` in `workspace`. When a required kind is missing, infer it from that repo's CI and manifests
per [repo-facts.md](repo-facts.md) and confirm the set with the Engineer. Keep the confirmed commands in
`<run>/<repo>/commands.md`; neither the target nor the home records them.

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

## 4. Check each target and hand off

For each changed target, run `verify-change` with `checkout=<worktree>`, `repo`, `checks`, `mutation`
(when found), `base=<baseSha>`, `checks-report=<run>/<repo>/build-0.md`,
`output=<run>/<repo>/checks-0.md`, and no `verification-map` or evidence. Independent targets may run at once.

Then compose the build handoff per `verify-change`'s `handoff.md`: `item` the issue key, each changed
target with its `worktree`, `baseSha` as `base` and its checks report, and each `dependency` in
`workspace` as unchanged, by its checkout or its `Available` reason. Write it to `<run>/handoff-0.md`
and run `node <verify-change dir>/scripts/handoff.mjs check --handoff <run>/handoff-0.md`. On a reject,
rerun that repo's `build-issue` with `verification=<run>/<repo>/checks-0.md`, then its check, the
compose and the check once more. A second reject stops the run with the handoff and its problems.

## 5. Report

Stop with the passing handoff: each target's worktree, branch, base and head, each unchanged revision
and every command outcome by repo. Integrated verification, review and the PRs across repos start
from that handoff and its reports.
