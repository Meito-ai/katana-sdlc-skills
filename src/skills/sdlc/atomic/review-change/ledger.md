# Ledger

[`scripts/ledger.mjs`](scripts/ledger.mjs) owns reading, writing, and validating the ledger format:

```
# Review ledger

<!-- katana:review-ledger:v1 -->

Outcome: accepted | revision needed | decision needed

## F1
- Axis: Spec | Standards | Correctness | Security
- Severity: Important | Nit | Pre-existing
- Decision needed: yes | no
- Repo: <owning repo>            (across repos only)
- Revision: <full SHA reviewed>  (across repos only)
- Location: <path>:<line> | <path>:<start>-<end>
- Summary: <one line>
- Evidence: <one line: code + cited spec/rule>
- Status: none | fixed | answered | escalated
- Reason: <implementer's reason, or empty>
- Verdict: open | closed
- Round: <round that set the verdict>
```

`Outcome` (computed by `ledger.mjs` from `Verdict: open` findings): `decision needed` if any open finding
has `Decision needed: yes`, else `revision needed` if any open `Important` finding remains, else `accepted`.

`Repo` and `Revision` appear on every finding of a ledger across repos and on none of a single-repo
ledger. `Location` is relative to `Repo`. Like the other reviewer-written fields, they never change
once written.

Ownership: implementer owns `Status` and `Reason` (blank in round 1, copied verbatim in re-reviews);
reviewer owns `Verdict` and `Round`.

Use one block per independently confirmed claim. Related blocks cite the same violated rule and cause
in `Evidence`, with their own locations and supporting observations. A coherent fix can put the same
commit in several `Reason` fields. Existing single-ID commits and ledgers without grouped evidence
remain valid.
