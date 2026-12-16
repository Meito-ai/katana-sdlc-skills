---
name: review-change
description: "Review a committed change in one round, each finding confirmed by a fresh-context validator, and write a findings ledger. Use when a branch needs a review or a re-review."
metadata:
  adapted-from: "https://github.com/mattpocock/skills (code-review skill); https://github.com/anthropics/claude-plugins-official (code-review plugin); https://github.com/anthropics/claude-code-security-review (security-review)"
  adapted-license: "MIT, Matt Pocock, see LICENSE-mattpocock-skills; Apache-2.0, Anthropic, see LICENSE-anthropic-code-review; MIT, Anthropic, see LICENSE-anthropic-security-review. The material was changed."
---

# Review Change

Review one commit range across four axes (Spec, Standards, Correctness, Security) and write confirmed
findings into a ledger at `output`. Fixing findings is the implementer's job; round count is the caller's.

When `since` is passed (a **re-review**), read [re-review.md](re-review.md) before step 1 — it modifies
steps 1–4, 6, and 7. When `handoff` is passed (a work item **across repos**), read [repos.md](repos.md)
before step 1 — it modifies steps 1–3, 6 and 7.

## Inputs

- **`base`** (required unless `handoff` is passed): base ref; diff is `git diff <base>...HEAD`.
- **`verification`** (required): path to `verify-change`'s report, stamped with `HEAD`.
- **`since`** (optional): previous round's commit; triggers re-review ([re-review.md](re-review.md)).
- **`ledger`** (optional; required with `since`): path to the previous round's addressed ledger.
- **`round`** (optional, with `since`): caller's current round number; use it to label the summary.
- **`issue`** (optional): inline text or file path with acceptance criteria.
- **`prd`** (optional): inline text or file path for the parent epic's PRD.
- **`adrs`** (optional): paths to accepted and branch-proposed ADRs (all treated as standards).
- **`contracts`** (optional): inline text or file path naming affected shared contracts and known
  provider/consumer repositories, roles and refs. Inspect the diff for other affected contracts.
- **`standards`** (optional): paths to repo standards (`CODING_STANDARDS.md`, `CONTRIBUTING.md`, `AGENTS.md`).
- **`verification-map`** (optional): path of the repo's verification pack directory, as the caller
  resolved it; absent or `none` means no pack. The pack counts as a standard.
- **`handoff`** (optional): path of the build handoff of a work item across repos; `verification` is
  then its integrated report ([repos.md](repos.md)).
- **`participants`** (required with `handoff`): one `<repo>@<revision>: <path>` line per repo, as
  `handoff.mjs resolve` prints them on this worker.
- **`workspace`** (optional, with `handoff`): workspace bindings whose per-repo `Instructions`,
  `Standards` and `ADRs` join the shared `standards` and `adrs` for that repo's code.

**Spec** = `issue` + `prd` alone.

## Outputs

- **`output`** (required): destination ledger path (distinct from `ledger` so re-reviews can diff versions).

- **`coverage`** (optional): destination for the commit-stamped cross-repo coverage report.
  Returns the coverage inline when omitted.

Writes its ports only on `done`, overwriting any file there, and no other file.

## Results

Ends with exactly one result on the last line of the reply.

- `done`: `done: <output>` after reporting all four axes side by side. Zero findings is still `done`
  (empty ledger). Route on the ledger's `Outcome:` line ([ledger.md](ledger.md)).
- `decision needed`: none — findings needing a choice are flagged `Decision needed: yes` in the ledger and
  end `done` for the caller to handle.
- `blocked`: `blocked: <reason>` — `missing <input>`, `output overwrites <input>`, `needs sub-agents`,
  `uncommitted changes`, `no changes`, `since is not in history`, `malformed ledger`,
  `verification is stale` (exact checks in Step 1), or, with `handoff`, `<repo> is not at <head>`.

## Steps

### 1. Preconditions

`<skill-dir>` is the directory holding this `SKILL.md`. Check in order; stop at the first failure:

1. Required input missing/unreadable (including missing `output`, or `since` without `ledger`):
   `blocked: missing <input>`.
2. `output` or `coverage` matches an input file path: `blocked: output overwrites <input>`.
   If both output paths match, end `blocked: output overwrites coverage`.
3. Harness cannot launch sub-agents: `blocked: needs sub-agents` (never review in-context).
4. `git status --porcelain` shows anything outside passed paths/directories: `blocked: uncommitted changes`.
5. `git rev-parse <base>` fails or `git diff <base>...HEAD` is empty: `blocked: no changes`.
6. If `since` is passed: run the two checks in [re-review.md](re-review.md) (`since is not in history`,
   `malformed ledger`).
7. Stamp check fails -> `blocked: verification is stale`:
   ```bash
   node <skill-dir>/scripts/ledger.mjs stamp --report <verification> --commit "$(git rev-parse HEAD)"
   ```

### 2. Gather

Read `verification`, `issue`, `prd`, `adrs`, `standards`, `contracts` and `verification-map`. Capture `git log <base>..HEAD --oneline` and
changed files. If neither `issue` nor `prd` was passed, skip the Spec reviewer and report
`Spec: skipped, no spec was passed`.

### 3. Review

Launch one foreground, fresh-context sub-agent per active axis in parallel. Give each only: the diff
command, its axis inputs below, the verbatim rule, and `<skill-dir>/reviewers.md` with its axis heading
(see [reviewers.md](reviewers.md)). Omit implementer reasoning, commit-message claims, and other axes.

**Verbatim rule for every reviewer and validator:** "Never call a review, a code-review skill or any review
command, and never start further agents. Do the work yourself, with your own tools."

- **Spec**: spec + `verification` + `standards` (for mutation rules).
- **Standards**: `standards` + `adrs` + mutation results from `verification`; with `verification-map`,
  also its path, `<base>`, and the spec, read only to tell whether a pack change is approved.
- **Correctness**: diff + `verification` + [provider/consumer review](contracts.md), using `contracts` and named standards.
- **Security**: diff.

Done when every started reviewer has returned. Collect cross-repo coverage separately from findings
and retain the named refs for their validators.

### 4. Validate

Launch one fresh-context validator per candidate in parallel with the verbatim rule, the single candidate,
its file/line, and the cited spec/rule (omit reviewer reasoning and other candidates). Each checks `HEAD`
and returns `confirmed` or `rejected` + one-line reason, plus whether the diff touched that line. Only
`confirmed` findings survive; one validator's word is final.

Align cross-repo rows with validation: a row is `fail` only for a confirmed incompatibility.
On rejection, record checked compatibility with the validator's observations, or record a gap if
compatibility could not be established.

Done when every candidate is `confirmed` or `rejected`.

### 5. Triage

For each confirmed finding:

1. **Filter style/cleanup**: drop unless required by a cited repo standard/ADR. Drop smell-baseline items
   unless the validator named concrete harm in this change (max severity `Nit`).
2. **Severity** (exactly one):
   - `Important`: user-facing bug, missing/wrong requirement, breached standard/ADR, missing, stale or
     unapproved weakened verification pack coverage, or exploitable vulnerability (blocks change).
   - `Nit`: real, small, non-blocking.
   - `Pre-existing`: real, on untouched lines (informational). Pack coverage of a surface the diff
     changes is never `Pre-existing`, even when the pack file is untouched.
3. **Decision-needed**: mark `true` when fixing requires an unsettled choice (behaviour, interface, or
   trade-off not decided by criteria, accepted ADRs, or standards; ADRs + standards alone if no spec).
   Mark `false` when the fix follows by direct analogy from a criterion, accepted ADR or standard, such
   as one that settles the same situation on another path, and name that rule in the evidence.

Cap `Nit`s at the 5 most useful across all axes; report how many were dropped.

### 6. Ledger

Assign IDs `F1`, `F2`, ... ordered Spec -> Standards -> Correctness -> Security. Pipe JSON on stdin (no
scratch file), with `status: "none"`, `reason: ""`, `verdict: "open"`, `round: 1`:

```json
{ "id": "F1", "axis": "Correctness", "severity": "Important", "decisionNeeded": false,
  "location": "src/a.js:12", "summary": "...", "evidence": "...",
  "status": "none", "reason": "", "verdict": "open", "round": 1 }
```

```bash
node <skill-dir>/scripts/ledger.mjs render --output <output> <<'JSON'
[ ...findings... ]
JSON
node <skill-dir>/scripts/ledger.mjs parse --input <output>
```

Fix any script validation error and re-run until `ledger.mjs` writes and parses `output` ([ledger.md](ledger.md)).

### 7. Report

Write or return the [coverage report](contracts.md#coverage-report). Present all four axes **side by side** (no cross-axis ranking) under headings Spec, Standards, Correctness,
Security (`no findings` or `skipped, no spec was passed` where empty). End with one summary line per axis
(count + worst severity). Report the reviewed revision, actual validator dispatch count and measured
review and validation elapsed durations; label estimates or unavailable values explicitly. Then `done: <output>`.
