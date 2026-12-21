# Cold start

Applies when fewer than 3 live open references are scored.

If the user supplied comparable examples for this run (including completed work), use them to
anchor estimates for this run only — keep them out of `anchors`, rankings, and tracker write-back,
and set `provisional: true` when live scored references are sparse or absent.

Otherwise, pick 3–5 unscored live open references spanning the range (smallest, largest, middle),
or all available if fewer. Score them per Step 3 with the **smallest item in each column at 1**, and
return them in `anchors` (with scores, rationales, and blocks) to seed future runs.

If an anchor lacks goal/scope (title or links only), record a `weak-anchor` problem and set
`provisional: true` on all ranks. If no candidates, scored references, or supplied examples exist,
score targets against each other (smallest = 1 per column) with `provisional: true`.
