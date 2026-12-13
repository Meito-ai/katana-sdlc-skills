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

Ground every row in the code and supplied inputs; leave any row they do not settle unanswered rather
than inventing a policy. In a design draft table, write that row's Value cell as
`open: <the question>` and mirror it under `## Open choices` with options and a recommendation
(write `none` for the section when no durable artifact changes). In triage, include every
unanswerable row among the open choices judged under the significance rubric.
