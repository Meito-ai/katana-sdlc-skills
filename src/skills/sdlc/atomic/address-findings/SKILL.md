---
name: address-findings
description: "Address the open findings of a review ledger: a fix commit, or an answered or escalated status with a reason, for each. Use when a review round left findings open."
---

# Address Findings

Give each open finding a fix commit, answer or escalation. Write the implementer's Status and Reason
columns. The caller owns the round count and the reviewer owns verdicts.

## Inputs

- **`ledger`** (required): the path of the findings ledger `review-change` writes.
- **`issue`** (optional): inline text or path of a file holding the issue, with its acceptance criteria.
- **`adrs`** (optional): the paths of the ADRs, the accepted ones and those proposed on the branch.
- **`history`** (optional): inline prior finding history or its path, including earlier IDs,
  attempted corrections and any recorded reassessment for this cycle.
- **`start`** (optional): full SHA of this repo at the start of this fix cycle, for recovering
  committed fixes on retry. Reuse the original SHA throughout the cycle.
- **`checks`** (optional): the commands that check the code a fix touches. With none, a fix is committed
  without a check and the reason says so.
- **`decisions`** (optional): inline text or file path, one `<question> -> <answer> (<who answered>)`
  line per answer. The last answer holds, with `(provisional)` only until a person answers. Strip one
  outer code fence and unescape backslashes before punctuation. Any malformed line ends
  `blocked: decisions is malformed`. Prefix a finding's question with its ID, e.g. `F2: Which limit?`.
- **`standards`** (optional): the paths of the repo's standards files, such as `CODING_STANDARDS.md`
  and the rules in `AGENTS.md`.
- **`repo`** (required when the ledger names a `Repo` on its findings): the repo this run fixes. Only
  its open findings are addressed; the others are left as they are, for that repo's own run.
- **`checkout`** (optional, with `repo`): that repo's worktree, where every git command and fix runs.
  Default: the current directory.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): addressed ledger path, distinct from `ledger` for comparison on re-review.

Writes its ports only on `done`, overwriting any file there, and no other file. The fixes themselves go
into commits.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`, the ledger with every open finding addressed. The reply lists, per finding,
  its outcome and reason.
- `decision needed`: none. An unsettled choice is decided by the nearest settled rule and recorded
  `(implementer)`. Only a fix that cannot be carried out is `escalated`, and the run still ends `done`;
  whoever calls the skill decides what an escalated finding needs.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable, or no `output` was passed, such as
    `missing ledger`.
  - `output overwrites <input>`: `output` is the path of one of the inputs.
  - `decisions is malformed`: a nonblank line fails normalization.
  - `malformed ledger`: the ledger does not parse, or its `Outcome:` line disagrees with its findings;
    the reason names the finding or the line.
  - `uncommitted changes`: the working tree is not clean.
  - `missing repo` or `checkout is behind the reviewed revision`: on a ledger across repos, as in step 1.
  - `cycle start is not in checkout history`: `start` is malformed or is not an ancestor of HEAD.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails:

1. A required input is missing: `blocked: missing <input>`. With no ledger passed, that is
   `blocked: missing ledger`, and with no `output`, `blocked: missing output`.
2. `output` is the path of an input file (`ledger`, or a file path in `issue`, `adrs`, `standards`, `history` or `decisions`):
   `blocked: output overwrites <input>`.
3. Validate `decisions` as described in Inputs.
4. `git status --porcelain` is dirty outside input/output paths: `blocked: uncommitted changes`,
   except when `start` and `history` identify a resumed dispatch. In that case, recover read-only.
5. The ledger does not parse: `blocked: malformed ledger`, naming the finding. Check it with
   `node <skill-dir>/scripts/address.mjs validate --ledger <ledger>`, which fails on a malformed block
   and on an `Outcome:` line that disagrees with the findings. On a ledger across repos, add
   `--repo <repo> --checkout <checkout>`: it also fails when no `repo` was passed
   (`blocked: missing repo`) or when the checkout does not hold the `Revision` a finding was reviewed
   at (`blocked: checkout is behind the reviewed revision`, naming the finding).

### 2. Read

Read the ledger, `issue`, `history`, `adrs` and `standards`. Select the owning repo's findings with
`Verdict: open` regardless of `Status`. With none, write `output` using step 4 and an empty update list.

With `start`, run `node <skill-dir>/scripts/address.mjs progress --ledger <ledger> --start <start>`
(add `--repo <repo> --checkout <checkout>` across repos). An invalid or unreachable start blocks.
Inspect the returned commits and check their effects and tests at HEAD. Reconstruct each applicable
`fixed` reason from that commit and its recorded decisions before editing. For legacy commits without
trailers, inspect `git log <start>..HEAD` and verify the same evidence. On a dirty resume, inspect
committed content at HEAD and recover fixes backed by their checks. Escalate unfinished IDs with
the obstruction, keeping the worktree intact. Continue at step 4.

### 3. Address

Group unfinished IDs by violated rule and underlying cause in this repo, using the evidence, prior
attempts and any reassessment. Inspect related paths in the reviewed change for variants. Keep
independent causes in separate groups and give each ID exactly one outcome.

1. **Unsettled choice: decide it.** When `Decision needed: yes` and `decisions` settles this
   finding's question, apply that answer as a fix or answer below and cite it in the reason, an
   `(implementer)` answer by its full line. When it
   does not, decide it yourself by the nearest settled rule: the criterion, ADR, standard or prior art
   that settles the most similar situation. Fix or answer it below, and end the reason with
   `F<n>: <question> -> <choice>, per <rule> (implementer)`.
2. **Fix: `fixed`.** State the violated rule, add regression tests for the group's in-scope variants
   and make one coherent correction. Then run `checks` on the specs that cover the touched files, on the
   uncommitted fix: a check that fails there escalates the group (4), however it would run after a commit.
   Only when they pass, stage only the group's paths by name and commit once for the group in this
   repo, with one `Finding: F<n>` trailer per applicable ID and `Decided:` trailers for any new
   implementer decisions. Start each reason
   with the same commit SHA and explain what changed for that finding.
3. **Answer: `answered`.** When the finding is wrong, already handled or out of this change's scope, make
   no change. The reason states why in one line and cites the code, the criterion or the rule that
   shows it.
4. **Escalate what you cannot carry out.** A failed or incomplete fix is `escalated` for each affected
   ID, including when a targeted check fails. Record the attempted correction, failure and recommended option. Undo only edits
   introduced by that uncommitted attempt, including its staging and test files. Preserve earlier
   commits, unrelated work and input files. Escalate changes outside the reviewed scope.

Finish when each open finding has an outcome and every `fixed` one cites its commit. Only independent
review changes verdicts.

### 4. Record

Write the outcomes as JSON, one object per open finding. They are passed to the script on stdin and
are not saved to a file:

```json
[
  { "id": "F1", "status": "fixed", "reason": "abc1234 loop now reads the last item" },
  { "id": "F2", "status": "fixed", "reason": "abc1234 covers the same loop in grouped batches" },
  { "id": "F3", "status": "escalated", "reason": "The fix breaks the export test: retry with A or B. Recommend A." }
]
```

Write the ledger by piping them in:

```bash
node <skill-dir>/scripts/address.mjs apply --ledger <ledger> --output <output> <<'JSON'
[ ...the outcomes... ]
JSON
```

For findings settled through `decisions`, add `--settled F2,F5` using only the IDs matched to their
specific questions. With `repo`, add `--repo <repo>`: only that repo's open findings need an outcome.
The script sets Status and Reason and nothing else. It fails, naming the finding, when an open finding
has no outcome, a reason is empty, a `fixed` reason does not start with a commit, a decision-needed
finding is neither `escalated`, `--settled`, nor records its own `(implementer)` decision, or an update
names a finding that is not open. When it fails, fix the outcome
it names and run it again. The skill ends `done` only with a ledger the script wrote.

### 5. Report

Reply with one line per open finding: its ID, its outcome and its reason. Say how many were fixed,
answered and escalated, and list each `(implementer)` decision and each escalated finding. Then
`done: <output>`.

## Ledger

Requires `review-change` for the ledger format. Only **Status** and **Reason** change. The reviewer
owns **Verdict** and **Round**. Preserve `Outcome:` or compute it for a legacy ledger without one.
