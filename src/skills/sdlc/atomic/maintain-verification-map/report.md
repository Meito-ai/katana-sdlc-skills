# Audit report

The report that step 8 of [SKILL.md](SKILL.md) writes, inline and to `output` when passed.

```
# Verification map audit

Outcome: clean | changed | blocked
Commit: <head at start>
Repair: <landed sha> | none
Verification pack: <pack.rel>
Repository: <repo>                  (with repo only)
Ref: <ref> at <head>                (with repo only)
Branch: <branch> | none             (with repo only)
Scope: all surfaces | surfaces <list> (filtered: no claim about other surfaces)
Churn base: <sha> (<input | pack-last-change>)

## Features
| Feature | Surface | Source review | Live | Where |
|---|---|---|---|---|
| <id> | <surface> | current, drift or suspect, with source refs | evidence, fail or gap per case | route attempted, prerequisite, artifact |

## Drift
- <feature or index> · documentation | harness · <what> · <source ref> · repaired | proposed

## Unmapped journeys
- <entry point> · <source path:line> · proposed case <feature-id>/<case-id> · <prerequisites> · proved | gap: <why>

## Suspected regressions
- <feature-id>/<case-id> · expected <assertion> · observed <result> · <artifact> · suspect change <sha or path>

## Proof
- Live pass: <report path> at <head>
- Recheck: <report path> at <candidate sha> | none
```

Write `none` under an empty section. A blocked report lists every blocked reason that applied.
