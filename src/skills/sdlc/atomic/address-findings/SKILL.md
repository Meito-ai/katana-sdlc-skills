---
name: address-findings
description: "Address the open findings of a review ledger: each gets a fix commit, or an answered or escalated status with a reason, and a finding marked decision-needed is escalated. Never changes a verdict; only the reviewer closes a finding. Use when a review round left open findings, or as the revise step of an unattended run."
---

# Address Findings

Take the open findings of a **ledger** (the one `review-change` writes) and give each of them an outcome:
a fix commit, or an `answered` or `escalated` status with a reason. The skill writes the implementer's
two columns, Status and Reason. It never touches a verdict or a round: closing a finding is the reviewer's
job, in the next round, and it never asks anyone anything.

One run is one pass over the ledger. Whoever calls the skill decides what happens next, such as another
review round.

## Inputs

- **`ledger`** (required): the path of the findings ledger, in the format `review-change` writes. The
  skill reads it and never edits it in place.
- **`issue`** (optional): the path of a file holding the issue, with its acceptance criteria.
- **`adrs`** (optional): the paths of the ADRs, the accepted ones and those proposed on the branch.
- **`checks`** (optional): the commands that check the code a fix touches. With none, a fix is committed
  without a check and the reason says so.
- **`standards`** (optional): the paths of the repo's standards files, such as `CODING_STANDARDS.md`
  and the rules in `AGENTS.md`.

A missing or unreadable required input ends the run as `blocked: missing <input>`. The skill never infers
one and never searches the repo for a ledger.

## Outputs

- **`output`** (required): the path the addressed ledger is written to, chosen by the caller. It is
  never the `ledger` input: the reviewer's next round checks the two versions against each other.

The skill writes its port only when it ends `done`, and overwrites a file already at its path. After any
other result, the port's path is as the caller left it. Apart from its fix commits, it writes no other
file.

## Results

The skill ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`, the ledger with every open finding addressed. The reply lists, per finding,
  its outcome and reason.
- `decision needed`: never. A finding marked decision-needed is recorded as `escalated`, and the run
  still ends `done`; whoever calls the skill takes the escalated findings to a person.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable, or no `output` was passed, such as
    `missing ledger`.
  - `output overwrites <input>`: `output` is the path of one of the inputs.
  - `malformed ledger`: the ledger does not parse; the reason names the finding.
  - `uncommitted changes`: the working tree is not clean.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails:

1. A required input is missing: `blocked: missing <input>`. With no ledger passed, that is
   `blocked: missing ledger`, and with no `output`, `blocked: missing output`.
2. `output` is the path of one of the inputs (`ledger`, or a path in `issue`, `adrs` or `standards`):
   `blocked: output overwrites <input>`.
3. `git status --porcelain` lists anything, tracked or untracked, apart from the paths passed to the
   skill and anything inside a passed directory: `blocked: uncommitted changes`. A caller may keep its
   files in the worktree.
4. The ledger does not parse: `blocked: malformed ledger`, naming the finding. Check it with
   `node <skill-dir>/scripts/address.mjs validate --ledger <ledger>`, which fails on a malformed block.

Done when the four preconditions passed.

### 2. Read

Read the ledger, and every path in `issue`, `adrs` and `standards`. The **open findings** are those whose
`Verdict` is `open`, whatever their `Status`: a finding the reviewer reopened is addressed again. A
finding whose verdict is `closed` is left alone. A ledger with no open finding is already addressed, and
the run ends `done` after writing it to `output` with step 4 and an empty update list.

### 3. Address

Take the open findings one at a time, in ledger order. Give each exactly one outcome.

1. **Decision-needed: `escalated`.** A finding marked `Decision needed: yes` is never fixed and never
   answered. Record it as `escalated` and state the choice in the reason: the options, and the one you
   would recommend. Change no code for it.
2. **Fix: `fixed`.** When the finding is right and its fix is dictated by the issue's acceptance criteria,
   an ADR or a standard, fix it. Make the smallest change that removes the cause the finding names, run
   the `checks` commands on the touched code, and commit it, one commit per finding, with the finding ID
   in the message. Stage only the files the fix changed, by name (`git add <file>...`), and never
   `git add -A`, `git add .` or `git commit -a`: a path passed to the skill may sit in the worktree, and
   it is never committed. The reason starts with the commit's short sha: `<sha> <what changed>`.
3. **Answer: `answered`.** When the finding is wrong, already handled or out of this change's scope, make
   no change. The reason states why in one line and cites the code, the criterion or the rule that
   shows it.
4. **Escalate what you cannot settle.** When a finding turns out to need a choice that the criteria, the
   ADRs and the standards do not settle, record it as `escalated` with the options, as in 1. The same
   goes for a fix that cannot be made without changing code the finding does not name.

Never change a finding's severity, axis, location, summary or evidence, and never weaken a finding to
`answered` to avoid work. A fix that breaks a `checks` command is not a fix: undo it and escalate.

Done when every open finding has an outcome and every `fixed` one has a commit.

### 4. Record

Write the outcomes as JSON, one object per open finding. They are passed to the script on stdin and
are not saved to a file:

```json
[
  { "id": "F1", "status": "fixed", "reason": "abc1234 loop now reads the last item" },
  { "id": "F2", "status": "escalated", "reason": "Two fixes differ in behaviour: A or B. Recommend A." }
]
```

Write the ledger by piping them in:

```bash
node <skill-dir>/scripts/address.mjs apply --ledger <ledger> --output <output> <<'JSON'
[ ...the outcomes... ]
JSON
```

The script sets Status and Reason and nothing else. It fails, naming the finding, when an open finding
has no outcome, a reason is empty, a `fixed` reason does not start with a commit, a decision-needed
finding is not `escalated`, or an update names a finding that is not open. When it fails, fix the outcome
it names and run it again. The skill ends `done` only with a ledger the script wrote.

### 5. Report

Reply with one line per open finding: its ID, its outcome and its reason. Say how many were fixed,
answered and escalated, and name the escalated ones, since they need a person's choice. Then
`done: <output>`.

## Ledger

This skill reads the ledger `review-change` writes, so it is used with that skill installed. The ledger is the one `review-change` defines: one fixed block per finding. This skill writes only the
**Status** (`none`, `fixed`, `answered` or `escalated`) and **Reason** fields. The **Verdict** and
**Round** fields are the reviewer's, and the output ledger carries them exactly as the input had them.
