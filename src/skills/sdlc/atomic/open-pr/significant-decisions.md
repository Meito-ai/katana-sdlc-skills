# Significant decisions in pull requests

Read during step 1 when composing or refreshing the PR description.

## Rules

- **Omit when none:** omit `## Significant decisions` completely when no significant implementation
  choices were made and no formal model was added or used.
- **Significant choices:** for each significant choice made during the build or a fix, report the
  choice, the **alternatives** considered, the **trade-offs**, and the supporting **evidence** pinned
  to current branch commits. Keep existing `(implementer)` decision records and ordinary PR evidence
  intact.
- **Formal models:** whenever a formal model is added or used, include it under
  `## Significant decisions` and state:
  1. the **rule and failure** it addresses,
  2. why the available **tests or other checks were insufficient**,
  3. what the model could **check more effectively** and why,
  4. **assumptions**, **bounds**, **actual results**, **limitations**, and **remaining uncertainty**,
  5. the **executable sequence tests** kept alongside the model.
  A PR listing only the model and its result fails validation.
- **Refresh without duplicating:** on PR refresh, update `## Significant decisions` in place without
  duplicating the heading or entries, removing the section if none remain, while keeping the
  `visual-pr` block and ordinary evidence intact.

## Script commands

Recover decisions from commit records and review history when not passed pre-structured:

```bash
node <skill-dir>/scripts/significant-decisions.mjs recover --base <base> [--checkout <checkout>] --ledger <ledger>
```

Upsert into the composed description and validate the result before publishing:

```bash
node <skill-dir>/scripts/significant-decisions.mjs upsert --body <output> --input <payload.json>
node <skill-dir>/scripts/significant-decisions.mjs validate --body <output>
```

Stale commit pins or missing required fields fail with a non-zero exit: recover or rerun the missing
or stale check before claiming verification, or end `blocked: malformed significant decisions`.
