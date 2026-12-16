---
name: address-findings
description: "Address the open findings of a review ledger: a fix commit, or an answered or escalated status with a reason, for each. Use when a review round left findings open."
---

# Address Findings

Take the open findings of a **ledger** (the one `review-change` writes) and give each of them an outcome:
a fix commit, or an `answered` or `escalated` status with a reason. The skill writes the implementer's
two columns, Status and Reason. Verdicts and rounds stay as the reviewer wrote them: closing a finding is
the reviewer's job, in the next round.

One run is one pass over the ledger. Whoever calls the skill decides what happens next, such as another
review round.

## Inputs

- **`ledger`** (required): the path of the findings ledger, in the format `review-change` writes. The
  skill reads it and writes its answers to `output`.
- **`issue`** (optional): inline text or path of a file holding the issue, with its acceptance criteria.
- **`adrs`** (optional): the paths of the ADRs, the accepted ones and those proposed on the branch.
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

- **`output`** (required): the path the addressed ledger is written to, chosen by the caller. It is a
  path other than the `ledger` input: the reviewer's next round checks the two versions against each
  other.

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

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails:

1. A required input is missing: `blocked: missing <input>`. With no ledger passed, that is
   `blocked: missing ledger`, and with no `output`, `blocked: missing output`.
2. `output` is the path of an input file (`ledger`, or a file path in `issue`, `adrs`, `standards` or `decisions`):
   `blocked: output overwrites <input>`.
3. Validate `decisions` as described in Inputs.
4. `git status --porcelain` lists anything, tracked or untracked, apart from the paths passed to the
   skill and anything inside a passed directory: `blocked: uncommitted changes`.
5. The ledger does not parse: `blocked: malformed ledger`, naming the finding. Check it with
   `node <skill-dir>/scripts/address.mjs validate --ledger <ledger>`, which fails on a malformed block
   and on an `Outcome:` line that disagrees with the findings. On a ledger across repos, add
   `--repo <repo> --checkout <checkout>`: it also fails when no `repo` was passed
   (`blocked: missing repo`) or when the checkout does not hold the `Revision` a finding was reviewed
   at (`blocked: checkout is behind the reviewed revision`, naming the finding).

### 2. Read

Read the ledger, `issue`, and every path in `adrs` and `standards`. The **open findings** are those whose
`Verdict` is `open`, whatever their `Status`: a finding the reviewer reopened is addressed again. A
finding whose verdict is `closed` is left alone. A ledger with no open finding is already addressed, and
the run ends `done` after writing it to `output` with step 4 and an empty update list.

### 3. Address

Take the open findings one at a time, in ledger order. Give each exactly one outcome.

1. **Unsettled choice: decide it.** When `Decision needed: yes` and `decisions` settles this
   finding's question, apply that answer as a fix or answer below and cite it in the reason, an
   `(implementer)` answer by its full line. When it
   does not, decide it yourself by the nearest settled rule: the criterion, ADR, standard or prior art
   that settles the most similar situation. Fix or answer it below, and end the reason with
   `F<n>: <question> -> <choice>, per <rule> (implementer)`.
2. **Fix: `fixed`.** When the finding is right and its fix is dictated by the issue's acceptance
   criteria, an ADR or a standard, fix it. Make the smallest change that removes the cause the finding
   names, run `checks` on the specs that cover the touched files (full checks run once, after the pass), and commit it, one commit per finding, with the
   finding ID in the message. Stage the files the fix changed by name (`git add <file>...`), so that a
   path passed to the skill, which may sit in the worktree, stays out of the commit. The reason starts
   with the commit's short sha: `<sha> <what changed>`.
3. **Answer: `answered`.** When the finding is wrong, already handled or out of this change's scope, make
   no change. The reason states why in one line and cites the code, the criterion or the rule that
   shows it.
4. **Escalate what you cannot carry out.** A failed or incomplete fix is `escalated`, with the options
   and your recommendation, and so is a fix that cannot be made without changing code the finding does
   not name. A choice nothing settles is decided as in 1.

A finding's severity, axis, location, summary and evidence stay as the reviewer wrote them. Answer a
finding only on the grounds in 3, never to avoid work: a finding that needs work is fixed or escalated.
A fix that breaks a `checks` command is not a fix: undo it and escalate.

Done when every open finding has an outcome and every `fixed` one has a commit.

### 4. Record

Write the outcomes as JSON, one object per open finding. They are passed to the script on stdin and
are not saved to a file:

```json
[
  { "id": "F1", "status": "fixed", "reason": "abc1234 loop now reads the last item" },
  { "id": "F2", "status": "fixed", "reason": "def5678 caps a batch at 100; F2: Which batch limit? -> 100, per AC3 (implementer)" },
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

This skill reads the ledger `review-change` writes, so it is used with that skill installed. The ledger is the one `review-change` defines: one fixed block per finding. This skill writes only the
**Status** (`none`, `fixed`, `answered` or `escalated`) and **Reason** fields. The **Verdict** and
**Round** fields are the reviewer's, and the output ledger carries them exactly as the input had them.
Addressing a finding does not close it, so the ledger's `Outcome:` line stays what the reviewer's
findings give; the output carries it, and a ledger written before that line existed gets it.
