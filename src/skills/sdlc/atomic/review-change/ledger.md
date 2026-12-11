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

Ownership: implementer owns `Status` and `Reason` (blank in round 1, copied verbatim in re-reviews);
reviewer owns `Verdict` and `Round`.
