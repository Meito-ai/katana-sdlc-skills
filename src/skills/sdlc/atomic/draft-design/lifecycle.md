# Artifact lifecycle

Apply whenever a design or change adds or modifies a **durable artifact**: a file or directory
convention, a report or ledger format, a katana block line, or any committed document other skills
read. Distinct from coupling's *lifecycle coupling* (co-locating modules that share build or
deployment cadence).

## The nine rows

Assess every added or changed durable artifact against all nine rows, grounding each row in the
code and supplied inputs:

| Aspect | Value |
|---|---|
| `creates` | `<what creates the artifact, and when>` |
| `reads` | `<every skill, script or process that reads it>` |
| `modifies` | `<what updates or rewrites it, and when>` |
| `validates` | `<what checks its shape or invariants>` |
| `detects drift` | `<what notices when it goes stale or diverges from its source>` |
| `when missing` | `<behaviour when the artifact is absent>` |
| `existing consumers and parsers` | `<current readers and parsers in the repo that touch it>` |
| `automated callers` | `<unattended or CI callers, scripts or hooks that read or invoke it>` |
| `precedence when two artifacts disagree` | `<which artifact wins on conflict, or how the conflict fails>` |

## In `draft-design`

- Emit `## Artifact lifecycle` in the draft with one nine-row table per added or changed durable
  artifact, naming the artifact above its table.
- Fill every row from the code and inputs. Write any row that code and inputs cannot answer as
  `open: <the question>`, and also list it under `## Open choices` with options and a
  recommendation.
- When no durable artifact is added or changed, write `none`.

## In `triage-tech-design`

- Check all nine rows for each added or changed durable artifact against the code and inputs.
- Report every row that code and inputs cannot answer as an open choice and judge it under the
  significance rubric. The rows add open choices to judge, not a new verdict.
