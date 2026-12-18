---
name: build-issue
description: "Build an issue test-first at its agreed seams, deciding missing routine ones, optionally recording ADRs and updating docs and verification pack, and report each criterion's test. Use when an issue is ready to build."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/implement"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering: tdd, diagnosing-bugs"
---

# Build issue

Build at the issue's agreed testing seams, commit applicable ADRs and doc updates, and report routine
choices.

## Requirements

- **`tdd` and `diagnosing-bugs`** from `mattpocock/skills` >= v1.3.2 (`apm.yml` declares them; a host
  pin overrides silently, so if either is missing end `blocked: missing <skill>` naming
  `engineering/<skill>`).

## Inputs

- **`issue`** (required): inline text or path of the issue and any approved design.
- **`checks`** (required): required lint, typecheck, build, test and single-test-file commands
  (single-test is dev-only, never final; run only these).
- **`checkout`** (optional): worktree for all git commands, edits and checks (default: repo root).
- **`repo`** (optional): repo name across repos, stamped as `Repo:`.
- **`standards`** (optional): paths of applicable standards (factory shared, then local; local wins on
  local code, shared on cross-repo contracts).
- **`prd`** (optional): inline text or path of its epic's PRD.
- **`design`** (optional): inline text or path of approved design not yet in the issue (plus approved
  `## Proposed ADRs`).
- **`adrs`** (optional): paths of accepted ADRs.
- **`adr-conventions`** (optional): path stating ADR location, format, statuses and significance
  criteria; enables step 2 and governs step 3.
- **`approved-adrs`** (optional): inline text or paths of approved ADR drafts to record before code,
  besides `## Proposed ADRs` in `design`.
- **`knowledge-base`** (optional): repo knowledge base path; enables step 4 doc updates.
- **`verification-map`** (optional): verification pack directory (`none` or absent = no pack); enables
  step 4 pack updates even without `knowledge-base`.
- **`code-diffs`** (optional): changed code repos for a map-only run per [product-map.md](product-map.md).
- **`base`** (optional): ref for step 4's `git diff <base>...HEAD` (default: default branch).
- **`verification`** (optional): report path whose failed checks or scenarios are fixed first.
- **`state-rules`** (optional): path of an earlier [state-rule summary](state-rules.md) to carry forward,
  possibly `output` itself.
- **`decisions`** (optional): inline text or path, one `<question> -> <answer> (<who answered>)` per
  line (last holds; `(provisional)` yields to a person; normalized published Markdown: unwrap one code
  fence, unescape `\` before punctuation; malformed line ends `blocked: decisions is malformed`).

A missing or unreadable required input ends `blocked: missing <input>`.

## Outputs

Returns the [build report](#build-report) inline by default.

- **`output`** (optional): path to write the build report instead of returning inline.

ADRs, code/tests, knowledge-base doc updates and verification pack updates go into distinct commits.
When `output` is passed, it is written only on `done`, overwriting any file there and no other file.

## Results

Ends with exactly one result on the last line of its reply.

- `done`: returns the build report inline and ends `done`, or writes it to `output` and ends
  `done: <output>`, once every criterion except `Repo DoD` passes a test at its seam, any requested ADRs
  and doc updates are committed, and the checks and the state-rule check pass.
- `decision needed`: the build needs a significant unsettled choice (step 3), contradicts an
  approved decision, or a go-ahead bug's regression test passes before any fix (name the
  unreproduced behaviour). Commits stay. Reply with that change, ending with this exact
  contiguous 3-line block (repeat one option verbatim, then ` - ` and the reason):

  ```
  Options: <option A> | <option B>
  Recommendation: <option> - <why>
  decision needed: <the change the build needs, and why>
  ```

  The caller adds the answer to `decisions` and reruns; the build resumes from its commits.
- `blocked`: `blocked: <reason>`:
  - `missing <input>` or `missing <skill>`.
  - `output overwrites <input>`: `output` matches an input file path but `state-rules`.
  - `decisions is malformed`: a non-blank line of `decisions` does not match the answer format.
  - `uncommitted changes`: the working tree holds changes apart from paths passed to the skill.
  - `checks fail: <check>`: a check still fails after the build for reasons outside the issue's criteria,
    such as a broken test the change did not touch.
  - `state rules fail: <rule>`: a rule still fails the state-rule check.
  - A `code-diffs` failure from [product-map.md](product-map.md).

## Steps

### 1. Preconditions

Check in order, ending at the first failure: missing required input; `output` matching an input path but `state-rules`;
malformed `decisions`; `tdd` or `diagnosing-bugs` not deployed; a dirty tree apart from passed paths.

### 2. Record ADRs (optional)

Run only with `adr-conventions`; when resuming, skip any ADR already committed on the branch.

1. Read `adr-conventions`. If the repo keeps no ADRs, skip this step and report `ADRs: none`.
2. Write each approved draft in `approved-adrs` (and any approved `## Proposed ADRs` in `design`) in the
   repo's format and directory with status accepted. Leave existing accepted ADRs unchanged; a new ADR
   supersedes an older one.
3. With `prd`, also backfill an accepted ADR for each significant decision the issue implements that
   no ADR records yet, judged by `adr-conventions`, else Spotify's rule: a new pattern, library or
   module boundary, or a reversal of an accepted ADR.
4. Commit any ADR files written, staged by name, apart: `docs: record ADRs for <issue>`.

### 3. Build

If `verification` was passed, fix its failed checks or observed E2E defects first. Pin each `(guard)` criterion first with a
test that passes today and must keep passing. Then:

- A bug starts with `diagnosing-bugs`: its loop from `## Current behaviour`, and its regression test at
  the issue's seam. For a go-ahead bug (`## Current behaviour` headed `Unconfirmed (go-ahead: …):`), the
  failing regression test is the reproduction: commit it, failing, before changing production code. If it
  passes before any fix, discard it, change no production code, and end `decision needed`, naming the
  behaviour it could not reproduce.
- Run `tdd` at the issue's testing seams for every criterion still failing: those seams are agreed,
  so `tdd` starts without asking.

When an operation depends on earlier ones, follow [state-rules.md](state-rules.md) first;
otherwise the report says `none` and why.

Whenever `tdd` or `diagnosing-bugs` raises a question, resolve it from the inputs (`issue`, `design`,
`prd`, `adrs`, `standards` and `decisions`). Record an `(implementer)` answer in the commit that
applies it, or an empty commit when none does, as a trailer line `Decided: <question> -> <answer> (implementer)`
(including alternatives, trade-offs, evidence and any focused formal model per [significant-decisions.md](significant-decisions.md)).
Judge a seam or other choice they don't settle by [significance.md](significance.md).

- **Routine**: decide it, following its prior art, and keep building. Record it in the commit that
  builds it as a trailer line `Decided: <choice> (prior art: <what it follows>)` — and when
  `adr-conventions` classify an order-sensitive, retry, interruption or concurrent choice as routine,
  still name the affected operations and interaction risk.
- **Significant**, an unsettled question, or a contradiction of an approved decision: end the run with
  `decision needed`.

A focused formal model is optional and permitted only per [significant-decisions.md](significant-decisions.md),
skipping it when ordinary checks suffice and keeping executable sequence tests either way.

Run typecheck and single tests as you go. Commit in small steps, staging files by name.

Done when every criterion except `Repo DoD` passes a test at its seam and the repo's definition of done
holds (on a shared integration branch, except what the issue defers to the final integration ticket).

### 4. Update docs and the verification pack (optional)

Run only with `knowledge-base` or `verification-map`. Read `git diff <base>...HEAD`.

With `knowledge-base`, update each existing doc in it whose contract, concept or procedure the change
altered so it describes the built code. Leave accurate docs and the pack alone; decisions belong in ADRs. Commit
changed docs, staged by name, apart: `docs: update <docs> for <the change>`.

With `verification-map`, update the pack per [pack-updates.md](pack-updates.md) (its shape:
[pack-contract.md](pack-contract.md)) in its own commit.

### 5. Check the committed build and report

Require a clean working tree apart from the passed ports. Run every required command, the full suite
included, on this final HEAD. If a check fails, fix it within scope, commit, and check the new HEAD.
End `blocked: checks fail: <check>` for an unresolved failure. Pipe the report to
`node <skill-dir>/scripts/state-rules.mjs check - --commit <HEAD>` (with `--checkout <checkout>` when
passed) and refresh each rule it names, else end `blocked: state rules fail: <rule>`. Confirm HEAD and the tree still match before returning the
[build report](#build-report) per Results.

## Build report

- **Criteria**: each criterion with the test that covers it at its seam; `Repo DoD` with how it holds.
- **Decided in the build**: every `Decided:` trailer in `git log <base>..HEAD`, including those of
  earlier runs, or `none`.
- **Significant decisions**: structured alternatives, trade-offs, evidence and any focused formal
  model per [significant-decisions.md](significant-decisions.md), or `none`.
- **ADRs**: each ADR committed (path, title, commit), `none`, or `skipped` (when `adr-conventions` was
  not passed).
- **Commits**: each commit with short sha and subject.
- **Docs**: each doc and pack file updated or added (path, what changed, commit), `none`, or
  `skipped` (no `knowledge-base` or `verification-map`).
- **State rules**: the `## State rules` section per [state-rules.md](state-rules.md).
Write `Commit: <full SHA>`, then `Repo: <repo>` when passed and `Worktree: <checkout path>`, above
the sections. End with `## Checks`, a Command / Exit / Result
table with backticked commands, escaped pipes and `0 | pass` results, then `Checks left changes: none`.
