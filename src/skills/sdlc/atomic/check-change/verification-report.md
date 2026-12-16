# Verification report

The one report format `check-change` and `verify-behavior` write and every reader parses. Stamp the
full commit above all results; a reader treats a report stamped at another commit as stale.

```
# Verification report

Commit: <full sha of HEAD>
Branch: <branch name, or detached>
Base:   <base ref>
Repo: <repo, only when passed>
Worktree: <absolute path of checkout>

## Checks
| Command | Exit | Result |
|---|---|---|
| `<command>` | <code> | pass |
| `<command>` | <code> | fail |
Checks left changes: <files> | none

### Failures
<for each failing command: its command and the last lines of its output>

## Mutation
Mutation command: <exact configured command>
Mutation base: <full merge-base sha>
Mutation run: completed | failed
Surviving mutants: none | not recorded
<file>:<line> <the mutation>

## Evidence
Evidence: off | <evidence>
| Criterion | Result | Where |
|---|---|---|
| AC1 | evidence | `<evidence>/AC1.png` |
| AC2 | gap | <why it could not be exercised> |
| AC3 | not user-visible | |
| AC4 | fail | <observed mismatch and artifact> |
| Feature: orders-export/expired-session | fail | base expectation retained: assertion-changed not authorized · HTTP 200 · `<evidence>/orders-export--expired-session.txt` |
```

Write one command per row, escape literal pipes in cells as `\|`, and omit the failures subsection when
empty. Without configured mutation write `Surviving mutants: not recorded`; a failed mutation run
records its exit code and diagnostic in its section. A section the run did not own reads
`Checks: skipped` or `Mutation: skipped`, unless copied verbatim from a current, clean report.

`fail` is an observed mismatch; `gap` is coverage that could not be had (a budget block, a missing
tool, an unstartable product), naming the obstacle. A map-driven run adds the map lines its evidence
steps name above the table, keeping one `Commit:` stamp.
