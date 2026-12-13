---
name: build-issue
description: "Build an issue test-first at its agreed seams, deciding missing routine ones, optionally recording ADRs and updating docs and verification pack, and report each criterion's test. Use when an issue is ready to build."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/implement"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering: tdd, diagnosing-bugs"
---

# Build issue

Build at the issue's agreed testing seams. Make every criterion pass, commit applicable ADRs and
knowledge-base updates, and report routine choices. Return significant unsettled choices as
`decision needed`.

## Requirements

- **`tdd` and `diagnosing-bugs`** from `mattpocock/skills` >= v1.3.2. This skill's `apm.yml` declares
  them, but a repo pinning `mattpocock/skills` keeps its own pin and subset silently: when one is not
  deployed, end `blocked: missing <skill>`, naming the `engineering/<skill>` path to add to the
  `mattpocock/skills` entry.

## Inputs

- **`issue`** (required): inline text or file path of the issue as it now stands, with any design
  approved for it.
- **`checks`** (required): the required lint, typecheck, build and test commands, including the single-test-file
  command for development, as the repo's `Checks:` line gives them. Run the single-file command during development
  with a test file, not as a parameterless final check.
- **`prd`** (optional): inline text or file path of its epic's PRD.
- **`design`** (optional): inline text or file path of an approved design not yet in the issue (also
  supplies approved `## Proposed ADRs` when recording ADRs).
- **`adrs`** (optional): paths of the accepted ADRs.
- **`adr-conventions`** (optional): path of the file stating where the repo keeps ADRs, their format,
  statuses and criteria (`AGENTS.md` / `CLAUDE.md` or a knowledge-base doc). Passing it enables step 2
  (pre-code ADR commits), and any significance criteria it states judge step 3's unsettled choices.
- **`approved-adrs`** (optional): inline text or paths of approved ADR drafts to record before code, in
  addition to any approved `## Proposed ADRs` in `design`.
- **`knowledge-base`** (optional): path of the repo's knowledge base (directory or file). Passing it
  enables step 4 (post-build doc updates).
- **`verification-map`** (optional): path of the repo's verification pack directory; absent or
  `none` means no pack. Passing it enables step 4's pack updates, even without `knowledge-base`.
- **`base`** (optional): ref the change is measured from (`git diff <base>...HEAD` in step 4); the
  repo's default branch when absent.
- **`verification`** (optional): path of a verification report whose failed checks or scenarios the build fixes
  first.
- **`decisions`** (optional): inline text or file path with one `<question> -> <answer> (<who answered>)`
  line per settled answer (last line for a question holds; `(provisional)` holds until a person answers;
  normalized published Markdown: unwrap one code fence, unescape `\` before punctuation). A line
  answering a question this skill returned earlier settles it. Any other non-blank line ends
  `blocked: decisions is malformed`.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

Returns the [build report](#build-report) inline by default.

- **`output`** (optional): path to write the build report instead of returning inline.

ADRs, code/tests, knowledge-base doc updates and verification pack updates go into distinct commits.
When `output` is passed, it is written only on `done`, overwriting any file there and no other file.

## Results

Ends with exactly one result on the last line of its reply.

- `done`: returns the build report inline and ends `done`, or writes it to `output` and ends
  `done: <output>`, once every criterion except `Repo DoD` passes a test at its seam, any requested ADRs
  and doc updates are committed, and the checks pass.
- `decision needed`: the build needs a significant choice the inputs don't settle (step 3), contradicts an
  approved decision, meets an unsettled question, or a go-ahead bug's regression test passes before any
  fix (naming the behaviour it could not reproduce). Commits so far stay. The reply gives only that
  change, with options and a
  recommendation:

  ```
  Options: <option A> | <option B>
  Recommendation: <option> - <why>
  decision needed: <the change the build needs, and why>
  ```

  The caller adds the answer to `decisions` and runs the skill again; the build resumes from its commits.
- `blocked`: `blocked: <reason>`:
  - `missing <input>` or `missing <skill>`.
  - `output overwrites <input>`: `output` matches an input file path.
  - `decisions is malformed`: a non-blank line of `decisions` does not match the answer format.
  - `uncommitted changes`: the working tree holds changes apart from paths passed to the skill.
  - `checks fail: <check>`: a check still fails after the build for reasons outside the issue's criteria,
    such as a broken test the change did not touch.

## Steps

### 1. Preconditions

Check in order, ending at the first failure: missing required input; `output` matching an input path;
malformed `decisions`; `tdd` or `diagnosing-bugs` not deployed; `git status --porcelain` listing
anything apart from paths passed to the skill.

### 2. Record ADRs (optional)

Run only when `adr-conventions` was passed; skip any ADR already committed on the branch when resuming.

1. Read `adr-conventions`. If the repo keeps no ADRs, skip this step and report `ADRs: none`.
2. Write each approved draft in `approved-adrs` (and any approved `## Proposed ADRs` in `design`) in the
   repo's format and directory with status accepted. Leave existing accepted ADRs unchanged; a new ADR
   supersedes an older one.
3. With `prd`, also record an accepted ADR for each implementation decision of significant impact that
   the issue implements and no ADR records yet (a backfill). Judge significant impact by
   `adr-conventions`, else Spotify's rule: a new pattern, library or module boundary, a reversal of an
   accepted ADR, or a backfill of an accepted decision no ADR records yet.
4. If any ADR files were written, stage them by name (`git add <path>`) and make one distinct commit:
   `docs: record ADRs for <issue>`.

### 3. Build

If `verification` was passed, fix its failed checks or observed E2E defects first. Pin each `(guard)` criterion first with a
test that passes today and must keep passing. Then:

- A bug starts with `diagnosing-bugs`: its loop from `## Current behaviour`, and its regression test at
  the issue's seam. For a go-ahead bug (`## Current behaviour` headed `Unconfirmed (go-ahead: …):`), the
  failing regression test is the reproduction: write the regression test at the issue's seam and commit it
  while failing before changing production code. If that regression test passes before any fix, discard the
  uncommitted test so the working tree stays clean, change no production code, and end `decision needed`,
  naming the behaviour it could not reproduce.
- Run `tdd` at the issue's testing seams for every criterion still failing: those seams are already
  agreed, so `tdd` starts without asking for them.

Whenever `tdd` or `diagnosing-bugs` raises a question, resolve it from the inputs (`issue`, `design`,
`prd`, `adrs` and `decisions`, where the last line for a question holds). When the build needs a seam or
other choice they don't settle, judge it by [significance.md](significance.md).

- **Routine**: decide it, following its prior art, and keep building. Record it in the commit that
  builds it as a trailer line `Decided: <choice> (prior art: <what it follows>)`.
- **Significant**, an unsettled question, or a contradiction of an approved decision: end the run with
  `decision needed`.

Run typecheck and single test files as you go. Commit in small steps, staging files by name.

Done when every criterion except `Repo DoD` passes a test at its seam, the repo's definition of done
holds (on a shared integration branch, excluding what the issue defers to the final integrate-and-verify
ticket).

### 4. Update docs and the verification pack (optional)

Run only when `knowledge-base` or `verification-map` was passed. Read the committed diff
(`git diff <base>...HEAD`, using the repo's default branch when `base` is absent).

With `knowledge-base`, update each existing doc in it whose contract, concept or procedure the change
altered so it describes the built code (a renamed glossary term, a changed interface, a new procedure
step). Leave accurate docs and the pack's files alone; architectural decisions belong in ADRs. If any
docs changed, stage them by name and make a distinct commit: `docs: update <docs> for <the change>`.

With `verification-map`, update the pack per [pack-updates.md](pack-updates.md) (its shape:
[pack-contract.md](pack-contract.md)) in its own commit. Then continue to step 5.

### 5. Check the committed build and report

Require a clean working tree apart from the passed ports. Run every required command on this final
HEAD, including the full suite. If a check fails, fix it within scope, commit, and check the new HEAD.
End `blocked: checks fail: <check>` for an unresolved failure. Confirm HEAD and the tree still match
before returning the report.

Return the [build report](#build-report) inline and end `done`, or write it to `output` and end
`done: <output>`.

## Build report

- **Criteria**: each criterion with the test that covers it at its seam; `Repo DoD` with how it holds.
- **Decided in the build**: every `Decided:` trailer in `git log <base>..HEAD`, including those of
  earlier runs, or `none`.
- **ADRs**: each ADR committed (path, title, commit), `none`, or `skipped` (when `adr-conventions` was
  not passed).
- **Commits**: each commit with short sha and subject.
- **Docs**: each doc and pack file updated or added (path, what changed, commit), `none`, or
  `skipped` (when neither `knowledge-base` nor `verification-map` was passed).
Write `Commit: <full SHA>` above the sections. End with `## Checks`, a Command / Exit / Result
table with backticked commands, escaped pipes and `0 | pass` results, then `Checks left changes: none`.
