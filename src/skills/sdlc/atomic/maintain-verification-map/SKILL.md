---
name: maintain-verification-map
description: "Audit a verification pack against the source and the running product, report drift, unmapped journeys and suspected regressions, and commit proven pack-only repairs. Use when a verification pack needs an audit."
metadata:
  adapted-from: "https://github.com/cursor/plugins/tree/6714489f/pstack/skills/maintain-verification-skill"
  adapted-license: "MIT, Lauren Tan; see LICENSE-cursor-plugins"
---

# Maintain Verification Map

Audit one verification pack ([pack-contract.md](pack-contract.md)): review every in-scope feature
against the source, drive every in-scope case live, look for journeys recent changes added without a
case, and repair what drifted. The unit of rigor is the feature: every in-scope feature gets a source
assessment and a live result.

The pack is the only thing this skill edits. Product code and product tests stay as they are: behaviour
that no longer matches an expectation is either drift in the pack, repaired here, or a suspected
regression, reported with its evidence and left for the caller. Cadence, retries, escalation, pushing
and publishing belong to the caller; the skill never pushes or opens a pull request.

## Requirements

- **`verify-change`**, which drives the live pass in its `features-only` mode. When it is not deployed,
  end `blocked: missing verify-change`.
- `git` and Node.js >= 20 for `<skill-dir>/scripts/audit-plan.mjs` and
  `<skill-dir>/scripts/check-pack-index.mjs`, where `<skill-dir>` is this skill's directory.

## Inputs

- **`verification-map`** (optional): path of the pack directory. Wins over the `Verification:` line
  under `### Implementation` in the katana block of `AGENTS.md`, then `CLAUDE.md`. When neither
  resolves to a readable pack, or the value is `none`, end `blocked: missing verification-map`.
- **`surfaces`** (optional): comma-separated surface names from the pack, or `all` (default). A
  filtered run audits only the features on those surfaces and makes no claim about the rest.
- **`base`** (optional): ref the churn sweep diffs from, through its merge base with HEAD. Defaults to
  the last commit that touched the pack.

## Outputs

Returns the [report](#report) inline by default.

- **`output`** (optional): a path outside the pack to write the report to as well, on `done` only.

Live-pass reports, evidence and the candidate worktree go under `$TMPDIR`, never in the checkout.
Evidence stays readable after the run: the report cites it.

## Results

Ends with exactly one result, as the last line of its reply, after the report.

- `done`: `done`, or `done: <output>` when `output` was passed. The report's `Outcome:` line is
  `clean` (complete coverage, nothing to repair, no commit) or `changed` (one pack-only commit on the
  current branch, named by `Repair:`).
- `decision needed`: none. Inputs fix the scope, and the evidence decides drift from regression; the
  caller decides what to do with a blocked report.
- `blocked`: `blocked: <reason>` after the report, with no repair commit:
  - `missing verification-map`, `missing verify-change`;
  - `uncommitted changes`: the checkout was dirty at the start;
  - `unknown surface <name>`, `no features in scope`, `invalid base <ref>`,
    `output overwrites verification-map`;
  - `suspected regression`: a case observed behaviour that contradicts its expectation;
  - `repair escapes verification-map`: a repair touches a path outside the pack;
  - `repair not proved`: a repaired or proposed case did not pass its live recheck;
  - `incomplete coverage`: an in-scope case ended `gap` or never ran;
  - `checkout changed`: HEAD moved or the checkout changed during the run;
  - `live pass blocked: <reason>`: `verify-change` ended blocked.

  When several apply, name the first in this list order, and list the rest in the report.

## Steps

### 1. Preflight

From the repository root, run:

```bash
node <skill-dir>/scripts/audit-plan.mjs plan [--verification-map <dir>] [--surfaces <list>] [--base <ref>] [--output <path>]
```

A nonzero exit prints `blocked: <reason>` and any detail lines: report them and end with that line. The
JSON pins `head`, the pack (`pack.rel`), the scope, the index findings, every in-scope feature with its
cases, entry points, source paths and shared dependencies, the churn `base`, and the files changed
since it (`churn.mapped` names the features that cover a file; `churn.unmapped` covers none).

### 2. Index findings

`index.findings` comes from the same checker `verify-change` runs (`scripts/check-pack-index.mjs`).
Each finding is drift: a missing or duplicate row, a dead link, an unindexed file. Plan its repair for
step 7. While findings remain, `verify-change` refuses the pack, so the live pass of step 5 runs on the
candidate instead, after the index repair; record that HEAD's index was invalid.

### 3. Source review

Get one read-only assessment per in-scope feature, following [source-review.md](source-review.md).
When the harness can launch sub-agents, give each feature its own worker in parallel. Otherwise review
the features one after another in this context. Either way, every in-scope feature ends with exactly one
assessment with source references; a missing one is reviewed again sequentially.

### 4. Churn sweep

Read each file in `churn.unmapped`, and each `churn.mapped` file whose change adds a route, command,
exported API or screen. A user journey no case covers is an **unmapped journey**: cite its source entry
point (`path:line`) and propose a case in the pack's format (a case in the owning feature, or a new
feature file and index row), with the prerequisites it needs. In a filtered run, keep only journeys on
the selected surfaces. Configuration, tests and internal refactors are not journeys.

### 5. Live pass

Call `verify-change` with `mode=features-only`, `verification-map=<pack.rel>`, `features` set to the
in-scope feature IDs, and a fresh `output` and `evidence` under `$TMPDIR`, and follow its steps in
full, preflight and confirm scripts included: a report written by hand is no live pass. Drive each case
as the pack writes it. When a case only passes with other steps, its row says so, and those steps are
drift for step 6. Then check its report:

```bash
node <skill-dir>/scripts/audit-plan.mjs coverage --report <live report> --commit <head> --pack <pack.rel> [--surfaces <list>]
```

It prints the cases that are `missing`, `failed` or `gaps`, and exits 0 only when every in-scope case
holds `evidence` at `head`. Record every feature in the report, including the ones it could not reach,
with the route attempted and the missing prerequisite.

### 6. Triage

Sort every disagreement the review, sweep or live pass found:

- **Documentation drift**: the pack's description, entry points, source paths, steps or obstacles
  disagree with the source while the product still meets every observable assertion. Repairable.
- **Harness drift**: the runbook or a pack-local helper cannot launch, check, seed, authenticate or
  drive a product that works. Repairable, including a prerequisite the map omits.
- **Suspected regression**: a case ran and observed behaviour contradicts an observable assertion.
  Source changes, commit messages and updated product tests never authorize a new expectation; only a
  tracked decision record (an ADR or approved spec in the repository) that names the new behaviour
  does, and the report cites it. Without one, keep the expectation, cite the evidence and the
  suspect change, and stop repairing: go to step 8 with `suspected regression`.
- **Gap**: a prerequisite or credential source is missing. Keep the case and its expectation, and
  name the prerequisite and the route attempted.

### 7. Repair on a candidate

Skip this step when nothing is repairable and no journey is unmapped. Otherwise:

1. `git worktree add --detach "$TMPDIR/<unique name>" <head>`, outside the checkout.
2. In that worktree, edit only files under `<pack.rel>`: the repairs from step 6, the index repairs
   from step 2 and the cases proposed in step 4. Commit them as one commit,
   `docs(verification): repair verification pack drift`, listing each repair in the body.
3. Check its scope:
   `node <skill-dir>/scripts/audit-plan.mjs scope --head <head> --candidate <sha> --pack <pack.rel>`.
4. Run `node <skill-dir>/scripts/check-pack-index.mjs <worktree>/<pack.rel>`; fix findings in the
   candidate (amend it) until it prints nothing.
5. Recheck live: call `verify-change` again as in step 5, with the worktree as its working directory,
   over every in-scope feature of the candidate's pack, new ones included, with a fresh `output` and
   `evidence`. Its preflight pins the candidate SHA, which `land` requires as the proof's `Commit:`.
6. From the original checkout, land it:

```bash
node <skill-dir>/scripts/audit-plan.mjs land --head <head> --candidate <sha> --pack <pack.rel> --proof <recheck report> [--surfaces <list>] [--output <path>]
```

`land` repeats the scope check, requires every in-scope case of the candidate to hold `evidence` in a
report stamped with the candidate, requires HEAD and the checkout unchanged, and fast-forwards the
current branch to the candidate: the proved commit is the repair. On a nonzero exit, report its
reason line and detail. Remove the worktree with `git worktree remove` whatever the result.

### 8. Report

Choose the outcome: `blocked` when any blocked reason applies; `changed` when `land` printed
`landed: <sha>`; `clean` when coverage at `head` was complete and nothing needed repair. Confirm
`git status --porcelain` is empty. Write the report, to `output` too on `done`, and end with the result
line.

## Report

```
# Verification map audit

Outcome: clean | changed | blocked
Commit: <head at start>
Repair: <landed sha> | none
Verification pack: <pack.rel>
Scope: all surfaces | surfaces <list> (filtered: no claim about other surfaces)
Churn base: <sha> (<input | pack-last-change>)

## Features
| Feature | Surface | Source review | Live | Where |
|---|---|---|---|---|
| <id> | <surface> | current, drift or suspect, with source refs | evidence, fail or gap per case | route attempted, prerequisite, artifact |

## Drift
- <feature or index> · documentation | harness · <what> · <source ref> · repaired | proposed

## Unmapped journeys
- <entry point> · <source path:line> · proposed case <feature-id>/<case-id> · <prerequisites> · proved | gap: <why>

## Suspected regressions
- <feature-id>/<case-id> · expected <assertion> · observed <result> · <artifact> · suspect change <sha or path>

## Proof
- Live pass: <report path> at <head>
- Recheck: <report path> at <candidate sha> | none
```

Write `none` under an empty section. A blocked report lists every blocked reason that applied.
