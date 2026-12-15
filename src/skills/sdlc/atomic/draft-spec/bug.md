# Bug

Applies when `reproduction` is passed (adds to Steps 1–3 of `SKILL.md`).

## 1. Read

Set `Severity:` from [severity.md](severity.md) and observed behaviour (level + reach + one-line rationale).
If observed behaviour fits two levels and `decisions` does not settle it, return `decision needed`.
Unconfirmed bugs take the reported level or `[add severity]`.

## 2. Body

- **Title / What to build**: the fixed behaviour.
- **Current behaviour**:
  - **Confirmed**: `Severity:` line, reproduction steps, observed vs expected behaviour, and code path by
    interface names.
  - **Unconfirmed (go-ahead)**: when `reproduction` is not `confirmed` and `decisions` carries
    `Proceed without a confirmed reproduction? -> yes (<who answered>)` from a named person (never
    `(provisional)`, `(implementer)` or another agent), `Severity:` line, then `Unconfirmed (go-ahead: <who>, <date>):` heading
    and restated report (including the unreachable system and error when `not run`). Any criterion whose
    expected behaviour is still missing keeps a placeholder.
  - **Unconfirmed**: `Severity:` line, then `Unconfirmed:` heading and restated report; criteria depending
    on missing facts keep placeholders.
- **Acceptance criteria**: add `(guard)` criteria for at-risk neighbouring behaviour from `area-notes`.
- **Out of scope**: unrelated defects noticed and redesigns beyond the fix.
- **Sources**: include reproduction (what ran and when).

## 3. Design

Attach the bug's testing seam at the highest public interface reaching the broken behaviour.
