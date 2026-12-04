# For callers

Read by a caller that shows a result or writes a block back; a run of the skill itself does neither.
`<skill-dir>` is the directory holding this file.

## Showing a result

A caller that shows the scores uses this form, so every preview reads the same. One entry per target, from
the result file:

```
WSJF 8.1 (1st of 4) · BV 13 · RR/OE 8 · TC 5 · Size 13
- BV 13: <its rationale>
- RR/OE 8: <its rationale>
- TC 5: <its rationale>
- Size 13: <its rationale>
Anchors (new, written back on publish): ENG-7 3.2 · ENG-9 2.0 · ENG-4 2.0
```

The `Anchors` line appears once, when `anchors` is not empty, with each anchor's id and WSJF. A rank reads
`(1st of 4, provisional)` when `provisional` is true. The problems follow, each with its item's id.

## Writing a block into a description

A caller puts a block into an item's description with the script, on the description as it stands: it
replaces the `## WSJF` section in place, or appends it, and leaves every other line as it was.

```bash
node <skill-dir>/scripts/wsjf.mjs upsert --description <current.md> --bv N --rroe N --tc N --size N --scored <today>
```

The inputs are the target's or anchor's from the result file.
