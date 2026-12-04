# Cold start

Read when fewer than 3 references are scored.

Propose **anchors** before scoring the targets. Pick 3 to 5 of the unscored references that span the
range (the smallest, the largest, one in between), or all of them when fewer remain. Score them as in step
4 of `SKILL.md`, setting **the smallest item in each column to 1**. The anchors come back in the result
with their scores, rationales and blocks, and become the reference set for every later run.

An anchor whose description states no goal or scope (a list of links, a title alone) is a **weak
anchor**: name it in the problems, and mark every rank in this run **provisional**. When no candidates
remain and no reference is scored, score the targets against each other, with the smallest in each
column at 1, and mark the ranks provisional.

