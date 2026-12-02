---
name: build-issue
description: "Build an issue test-first at its agreed testing seams: pin each guard criterion, run tdd at the seams (diagnosing-bugs first for a bug), answer their questions from the issue and its approved design, commit in small steps, and report each criterion with the test that covers it. Returns a decision when the build needs a seam, a choice or a change the design does not hold. Use when an issue is ready to build, or as the build step of an unattended run."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/implement"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering: tdd, diagnosing-bugs"
---

# Build issue

Make an issue's acceptance criteria true, test-first, at the seams the issue agreed. The issue is the
contract: its testing seams are where the tests attach, and its criteria are what the build makes
true. The skill writes code and tests and commits them. It never changes the design: what the design
does not hold comes back as a decision.

Adapted from `implement` of `mattpocock/skills` v1.3.2 ([licence](LICENSE-mattpocock-skills)): `tdd` at
agreed seams, the check cadence and the commits.

## Requirements

- **`tdd` and `diagnosing-bugs`** from `mattpocock/skills` >= v1.3.2. This skill's `apm.yml` declares
  them, but a repo that already pins `mattpocock/skills` keeps its own pin and subset, silently: when one
  is not deployed, end `blocked: missing <skill>`, naming the `engineering/<skill>` path to add to the
  `mattpocock/skills` entry.

## Inputs

- **`issue`** (required): the path of the issue as it now stands, with any design approved for it.
- **`checks`** (required): the typecheck, single-test-file and full-suite commands, as the repo's
  `Checks:` line gives them.
- **`prd`** (optional): the path of its epic's PRD.
- **`design`** (optional): the path of a design approved for this change that is not in the issue yet.
- **`adrs`** (optional): the paths of the accepted ADRs.
- **`verification`** (optional): the path of a verification report whose failing checks the build
  fixes first.
- **`decisions`** (optional): the path of a file of answers to questions this skill returned earlier,
  one line each: `<question> -> <answer> (<who answered>)`.

A missing or unreadable required input ends the run as `blocked: missing <input>`. The skill never
infers one.

## Outputs

- **`output`** (required): the path the [build report](#build-report) is written to.

The skill writes its port only when it ends `done`, and overwrites a file already at its path. After any
other result, the port's path is as the caller left it. Apart from its commits, it writes no other file.

## Results

The skill ends with exactly one result, as the last lines of its reply.

- `done`: `done: <output>`, when every criterion except `Repo DoD` passes a test at its seam and the
  checks pass.
- `decision needed`: the build needs a seam the issue doesn't list, contradicts an approved decision,
  or needs a new decision. The commits so far stay. The reply gives only that change, with its options
  and a recommendation:

  ```
  decision needed: <the change the build needs, and why>
  Options: <option A> | <option B>
  Recommendation: <option> - <why>
  ```

  The caller gets the change approved, writes it into the issue, and runs the skill again; the build
  resumes from its commits.
- `blocked`: `blocked: <reason>`:
  - `missing <input>` or `missing <skill>`.
  - `output overwrites <input>`: `output` is one of the inputs.
  - `uncommitted changes`: the working tree holds changes apart from the paths passed to the skill.
  - `checks fail: <check>`: a check still fails after the build, and the failure is outside the issue's
    criteria, such as a broken test the change did not touch.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails: a missing required input or `output`; `output`
being one of the inputs; `tdd` or `diagnosing-bugs` not deployed; `git status --porcelain` listing
anything apart from the paths passed to the skill.

### 2. Build

Pin each `(guard)` criterion first, with a test that passes today and must keep passing. Then:

- A bug starts with `diagnosing-bugs`: its loop from the reproduction in `## Current behaviour`, and its
  regression test at the issue's seam.
- Run `tdd` at the issue's testing seams for every criterion still failing: they are the seams `tdd`
  needs agreed, so it starts without that question.

Whenever `tdd` or `diagnosing-bugs` raises a question, answer it from the inputs: the issue, the design,
the PRD, the ADRs and `decisions`. A question the inputs do not settle ends the run with a
`decision needed`, as do a seam the issue doesn't list, a contradiction of an approved decision, and a
new decision. Run the typecheck and single test files as you go, the full suite at the end, and commit
in small steps, staging the files by name.

Done when every criterion except `Repo DoD` passes a test at its seam, the repo's definition of done
holds, and the checks pass. On a shared integration branch, what the issue leaves to the final
integrate-and-verify issue is excepted.

### 3. Write

Write the [build report](#build-report) to `output`. Then `done: <output>`.

## Build report

- For each criterion, the test that covers it, at its seam; `Repo DoD` with how it holds.
- The commits, each with its short sha and subject.
- The checks, each with its result on the last commit.
