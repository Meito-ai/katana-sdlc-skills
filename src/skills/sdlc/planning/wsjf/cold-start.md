# Cold start

Applies when fewer than 3 references are scored.

Pick 3–5 unscored references spanning the range (smallest, largest, middle), or all available if fewer.
Score them per Step 4 with the **smallest item in each column at 1**, and return them in `anchors` (with
scores, rationales, and blocks) to seed future runs.

If an anchor lacks goal/scope (title or links only), record a `weak-anchor` problem and set `provisional:
true` on all ranks. If no candidates or scored references exist, score targets against each other (smallest
= 1 per column) with `provisional: true`.
