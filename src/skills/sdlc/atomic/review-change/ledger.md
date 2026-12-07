# Ledger

The ledger is markdown with one fixed block per finding, and [`scripts/ledger.mjs`](scripts/ledger.mjs) is
the only thing that writes or reads it:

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
- Evidence: <one line: the code, and the spec line or rule it cites>
- Status: none | fixed | answered | escalated
- Reason: <the implementer's reason, empty when none>
- Verdict: open | closed
- Round: <the round that set the verdict>
```

`Outcome` is the one line a caller routes on, and the script computes it from the findings: `decision
needed` when an open finding is marked `Decision needed: yes`, otherwise `revision needed` when an open
`Important` finding remains, otherwise `accepted`. A finding is open when its `Verdict` is `open`. `parse`
recomputes the outcome and rejects a line that disagrees; a ledger written before the line existed has
none, and `parse` accepts it.

`Status` and `Reason` are the implementer's; `Verdict` and `Round` are the reviewer's. A first round
writes the implementer's columns blank; a re-review copies them as it found them.
