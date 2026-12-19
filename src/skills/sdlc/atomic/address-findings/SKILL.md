---
name: address-findings
description: "Address the open findings of a review ledger: a fix commit, or an answered or escalated status with a reason, for each. Use when a review round left findings open."
---

# Address Findings

Give each open finding a fix commit, answer or escalation. Write the implementer's Status and Reason
columns. The caller owns the round count and the reviewer owns verdicts.

## Inputs

- **`ledger`** (required): path of the findings ledger `review-change` writes.
- **`issue`** (optional): inline text or path holding the issue and its acceptance criteria.
- **`adrs`** (optional): paths of accepted and branch-proposed ADRs.
- **`history`** (optional): inline prior history or path holding prior IDs, attempts and any
  reassessment ([attempts.md](attempts.md)).
- **`cycle`** (optional): current outer fix cycle (`1`–`3`), used with `history` to recover
  remaining per-class attempts.
- **`start`** (optional): full SHA at the start of this fix cycle for recovering committed fixes on
  retry; reuse it throughout the cycle.
- **`checks`** (optional): commands checking touched code; run each applicable command in full before
  committing. With none, commit unchecked and say why.
- **`decisions`** (optional): inline text or path, one `<question> -> <answer> (<who answered>)`
  line per answer (last holds; `(provisional)` yields to a person; normalized published Markdown:
  unwrap one code fence, unescape `\` before punctuation; malformed line ends
  `blocked: decisions is malformed`). Prefix finding questions with ID, e.g. `F2: Which limit?`.
- **`standards`** (optional): paths of repo standards (`CODING_STANDARDS.md`, `AGENTS.md`).
- **`repo`** (required when the ledger names a `Repo`): owning repo to fix; other repos stay untouched.
- **`checkout`** (optional, with `repo`): that repo's worktree (default: current directory).
- **`state-rules`** (optional): path of the current [state-rule summary](state-rules.md).

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): addressed ledger path, distinct from `ledger` for comparison on re-review.
- **`state-rules-output`** (optional, with `state-rules`): path for the updated summary.

Writes its ports only on `done`, overwriting any file there, and no other file.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`, the ledger with every open finding addressed.
- `decision needed`: none. An unsettled choice is decided by the nearest settled rule and recorded
  `(implementer)`. Only a fix that cannot be carried out is `escalated`; the run still ends `done` and
  the caller decides what it needs.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input or `output` is absent or unreadable, such as `missing ledger`.
  - `output overwrites <input>`: a port is the path of an input.
  - `decisions is malformed`: a nonblank line fails normalization.
  - `malformed ledger`: the ledger does not parse, or its `Outcome:` line disagrees with its findings;
    the reason names the finding or the line.
  - `uncommitted changes`: the working tree is not clean.
  - `missing repo` or `checkout is behind the reviewed revision`: on a ledger across repos, as in step 1.
  - `cycle start is not in checkout history`: `start` is malformed or is not an ancestor of HEAD.
  - `history is malformed`: `history` is unreadable or breaks the 1–3 attempt cap.
  - `state rules fail: <rule>`: a rule still fails the state-rule check.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails:

1. A required input is missing: `blocked: missing <input>`.
2. `output` or `state-rules-output` is the path of an input file (`ledger`, `state-rules`, or a file
   path in `issue`, `adrs`, `standards`, `history` or `decisions`): `blocked: output overwrites <input>`.
3. Validate `decisions` as described in Inputs.
4. `git status --porcelain` is dirty outside input/output paths: `blocked: uncommitted changes`,
   except on a dispatch `start` and `history` show resumed, which recovers read-only.
5. The ledger does not parse: `blocked: malformed ledger`, naming the finding. Check it with
   `node <skill-dir>/scripts/address.mjs validate --ledger <ledger>`, which fails on a malformed block
   and on an `Outcome:` line that disagrees with the findings. On a ledger across repos, add
   `--repo <repo> --checkout <checkout>`: it also fails without `repo` (`blocked: missing repo`) or when
   the checkout lacks a finding's reviewed `Revision` (`blocked: checkout is behind the reviewed revision`).

### 2. Read

Read the ledger, `issue`, `history`, `adrs` and `standards`. Select the owning repo's findings with
`Verdict: open` regardless of `Status`. With none, write `output` using step 4 and an empty update list.

With `history` and `cycle`, recover consumed and remaining per-class attempts via
`node <skill-dir>/scripts/address.mjs attempts --ledger <ledger> --history <history> --cycle <cycle>`
(add `--repo <repo>` across repos; see [attempts.md](attempts.md)). With `start`, run
`node <skill-dir>/scripts/address.mjs progress --ledger <ledger> --start <start>` (add `--repo <repo> --checkout <checkout>` across repos).
Inspect returned commits and verify their effects and
tests at HEAD; reconstruct `fixed` reasons before editing (check `git log <start>..HEAD` for legacy
commits without trailers). On a dirty resume, recover check-backed commits read-only, escalate
unfinished IDs keeping the worktree intact, and continue at step 4.

### 3. Address

Group unfinished IDs by shared violated rule (even when technical causes differ across variants) in
this repo, using the evidence, prior attempts and any reassessment. Inspect related paths in the
reviewed change for variants. Keep unrelated rules in separate groups and give each ID one outcome.

1. **Unsettled choice: decide it.** When `Decision needed: yes` and `decisions` settles this
   finding's question, apply that answer as a fix or answer below and cite it in the reason, an
   `(implementer)` answer by its full line. Otherwise decide by the closest criterion, ADR, standard
   or prior art, fix or answer below, and end the reason with
   `F<n>: <question> -> <choice>, per <rule> (implementer)`. Record significant choices and any
   focused formal model per [attempts.md](attempts.md#significant-decisions-and-formal-models).
2. **Fix: `fixed`.** State the violated rule and defect class, add regression tests for the group's
   in-scope variants and make one coherent correction (explaining a materially different approach
   when prior attempts or cycles failed). Run each applicable supplied `checks` command in full on
   the uncommitted fix (narrow only a test-path placeholder to touched specs; never omit part of a
   compound command). For a rule depending on earlier operations, follow
   [state-rules.md](state-rules.md): extend or add its sequence test, show it failing at the reviewed
   revision and passing after the correction, and run related sequences, ones that passed before
   included; any failing sequence fails the attempt. On failure, leave that edit uncommitted, undo
   only that attempt's edits, and retry up to 3 attempts per class per outer cycle (counting attempt
   1 and prior `history` attempts even under replacement IDs) per [attempts.md](attempts.md); at
   exhaustion or scope conflict, escalate (4) while unrelated passing groups proceed. Commit and mark
   `fixed` only after every applicable check passes in full before committing (or with no `checks`);
   partial or post-commit checks never qualify a fix. Stage only the group's paths by name and commit
   once per group, with `Finding: F<n>` per fixed ID, `Decided:` for new implementer decisions, and
   any significant-choice or formal-model trailers per
   [attempts.md](attempts.md#significant-decisions-and-formal-models). Start each reason with that
   commit SHA; for a state rule, update its summary and follow the SHA with the rule ID and its
   `Test` reference (`<path>` › `<test>`).
3. **Answer: `answered`.** If wrong, already handled or out of scope, make no change; give a one-line
   reason citing the code, criterion or rule.
4. **Escalate what you cannot carry out.** Escalate each affected ID once its 3-attempt class budget
   is exhausted or no viable fix fits approved scope (recording `scope-conflict` or `expansion` per
   [attempts.md](attempts.md#exhaustion-and-scope-conflict)). Record tried approaches, failure and
   recommended option, keeping earlier commits, unrelated work and input files.

Only independent review changes verdicts.

### 4. Record

With `state-rules-output`, first pipe the updated summary, its `Commit:` at HEAD, to
`node <skill-dir>/scripts/state-rules.mjs check - --commit <HEAD>` (adding `--checkout <checkout>`
across repos); still failing, end `blocked: state rules fail: <rule>`. Then pipe the outcomes as JSON,
one object per open finding, saved to no file:

```json
[
  { "id": "F1", "status": "fixed", "reason": "abc1234 loop now reads the last item" },
  { "id": "F2", "status": "fixed", "reason": "abc1234 covers the same loop in grouped batches" },
  { "id": "F3", "status": "escalated", "reason": "The fix breaks the export test: retry with A or B. Recommend A." }
]
```

```bash
node <skill-dir>/scripts/address.mjs apply --ledger <ledger> --output <output> <<'JSON'
[ ...the outcomes... ]
JSON
```

For findings settled through `decisions`, add `--settled F2,F5` using only the IDs matched to their
questions. With `repo`, add `--repo <repo>`: only that repo's open findings need an outcome.
It fails, naming the finding, on a missing outcome, an empty
reason, a `fixed` reason not starting with a commit, a decision-needed finding that is neither
`escalated`, `--settled`, nor records its own `(implementer)` decision, or an update to a finding that
is not open; fix that outcome and rerun. The skill ends `done` only with a ledger the script wrote, then
writes the checked summary to `state-rules-output`.

### 5. Report

Reply with one line per open finding (ID, outcome, reason), counts fixed/answered/escalated, each
`(implementer)` decision, each escalated finding, per-class attempt records (`cycle`, `attempt`,
`class`, `ids`, `owners`, `approach`, `result`, `check`, `commit`/`none`, `evidence`), each rule's test
and its before/after result, and any `scope-conflict`/`expansion`. Then `done: <output>`.

## Ledger

Requires `review-change` for the ledger format. Only **Status** and **Reason** change. The reviewer
owns **Verdict** and **Round**. Preserve `Outcome:` or compute it for a legacy ledger without one.
