# Ledger

The ledger is markdown with one fixed block per finding, and [`scripts/ledger.mjs`](scripts/ledger.mjs) is
the only thing that writes or reads it:

```
# Review ledger

<!-- katana:review-ledger:v1 -->

## F1
- Axis: Spec | Standards | Correctness | Security
- Severity: Important | Nit | Pre-existing
- Decision needed: yes | no
- Location: <path>:<line> | <path>:<start>-<end>
- Summary: <one line>
- Evidence: <one line: the code, and the spec line or rule it cites>
- Status: none | fixed | answered | escalated
- Reason: <the implementer's reason, empty when none>
- Verdict: open | closed
- Round: <the round that set the verdict>
```

`Status` and `Reason` are the implementer's; `Verdict` and `Round` are the reviewer's. A first round
writes the implementer's columns blank; a re-review copies them as it found them.
