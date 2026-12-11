# Bug

Read when `reproduction` was passed. Each section below is the step of `SKILL.md` it adds to.

## 1. Read

Settle the `Severity:` line first, from the [severity table](severity.md) and the observed behaviour: the
level with its reach and a one-line rationale. When the observed behaviour fits two levels and `decisions`
does not settle it, end with `decision needed`. An unconfirmed bug takes the level the report describes,
or `[add severity]`.

## 2. Body

- **Title** and **What to build**: the fixed behaviour.
- **Current behaviour**:
  - A **confirmed bug**: the `Severity:` line, then the reproduction's steps, the observed and the
    expected behaviour, and the code path, named by its interfaces.
  - An **unconfirmed bug**: the `Severity:` line, then the restated report under a heading line
    `Unconfirmed:`. Every criterion that depends on a fact the triage notes ask for keeps its
    placeholder.
- **Acceptance criteria**: add a `(guard)` for neighbouring behaviour the area notes show at risk.
- **Out of scope**: also other defects noticed on the way, and any redesign beyond the fix.
- **Sources**: also the reproduction: what was run, and when.

## 3. Design sections

The bug's seam is the highest public interface that reaches the wrong behaviour.
