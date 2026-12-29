# For callers

For callers displaying WSJF results or writing blocks back (`<skill-dir>` is this file's directory).

## Showing a result

Format one entry per target:

```
WSJF 8.1 (1st of 4) · BV 13 · RR/OE 8 · TC 5 · Size 13
- BV 13: <rationale>
- RR/OE 8: <rationale>
- TC 5: <rationale>
- Size 13: <rationale>
Anchors (new, written back on publish): ENG-7 3.2 · ENG-9 2.0 · ENG-4 2.0
```

Include `Anchors` once when `anchors` is non-empty (id + WSJF). Anchors are issues the search found, so
write a block to one only after the user has seen this list and approved it, on its own or as part of the
publication preview; otherwise leave them unwritten and say so. Append `, provisional` to the rank when
`provisional` is true, then list `problems` with item ids.

## Writing a block

Replace or append `## WSJF` in place without altering other lines:

```bash
node '<skill-dir>/scripts/wsjf.mjs' upsert --description '<current.md>' --bv N --rroe N --tc N --size N --scored <today> > '<updated.md>'
```

Both files are temporary, outside the repo. Send the updated file, not text copied from the terminal, which
can garble non-English characters on Windows.
