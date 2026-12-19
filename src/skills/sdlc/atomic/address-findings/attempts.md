# Attempt budget and recovery

Read when `history` or `cycle` is passed, when a supplied check fails, or when a fix records a
significant choice or considers a focused formal model.

## Budget

Each defect class (shared violated rule and underlying cause) gets up to **three** internal correction
attempts per outer fix cycle across the work item, counting the first attempt. When `history` and
`cycle` are passed, run:

```bash
node <skill-dir>/scripts/address.mjs attempts --ledger <ledger> --history <history> --cycle <cycle> [--repo <repo>]
```

The script matches each open finding to recorded attempts by finding ID, reassessment link or shared
rule/cause — even under a replacement ID or across owning repos — and returns `used`, `remaining`,
`exhausted`, `previouslyExhausted`, `requiresMateriallyDifferent`, `scopeConflict` and
`priorApproaches`. Never infer unused budget when `history` is unreadable or malformed; end
`blocked: history is malformed`.

## Retrying a failed attempt

When `checks` fails on an uncommitted fix:

1. Count the attempt and undo only edits introduced by that uncommitted attempt (staging and test
   files included); preserve earlier commits, unrelated work and input files.
2. Record the attempt (`cycle`, `attempt`, `class`, `ids`, `owners`, `approach`, `result: failed`,
   `check`, `commit: none`, `evidence`) for the reply.
3. If `remaining > 0`, try a materially different in-scope correction within this dispatch and rerun
   each applicable supplied check command in full while the edit is still uncommitted. Commit and
   mark `fixed` only after every applicable check passes in full before committing (or when `checks`
   was omitted); a partial or post-commit check does not verify a fix.

## Exhaustion and scope conflict

- **Exhausted (`used >= 3`)**: make no further edits to that class in this cycle. Escalate every open
  ID of the class with all attempted approaches, failure evidence and recommended option. A correction
  in a later cycle must explain a materially different approach.
- **Scope conflict**: if no viable correction fits approved scope (`scopeConflict` or discovered
  during a fix), make no out-of-scope edit, escalate the affected IDs, and report `scope-conflict`
  with the conflicting rule/decision and evidence so the caller stops this run. Only a proven
  conflict with an approved rule or decision is `scope-conflict`.
- **Expansion**: when the only viable fix needs a capability, guarantee or design the approved scope
  does not cover, but nothing forbids it, make no edit, escalate the affected IDs and record
  `Result: expansion` with what it needs, so the caller pauses for the Engineer instead of stopping.

## Significant decisions and formal models

When a fix resolves a significant in-scope choice (never changing scope), record its
`Significant-Decision:`, `Alternatives:`, `Trade-offs:` and `Evidence:` lines alongside the
`Decided:` trailer in the fix commit message so resume and PR reporting recover them intact.

Add a focused formal model during a fix **only** when naming a specific rule at risk, explaining
what ordinary tests or other checks leave uncertain, and showing how modelling adds meaningful
coverage; skip the model when ordinary checks suffice, and keep executable sequence tests in either
case. Record `Formal-Model:`, `Rule:`, `Failure:`, `Verification-Gap:`, `Model-Advantage:`,
`Assumptions:`, `Bounds:`, `Results:`, `Limitations:`, `Remaining-Uncertainty:` and
`Sequence-Tests:` in the commit message and finding reason.
