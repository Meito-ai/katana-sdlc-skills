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

Keep all intermediate data on stdin (write no scratch files and never write `output` before step-1
validation passes).

Recover from commit records and review history when `significant-decisions` is omitted, and pipe the
JSON on stdin to `render` (or pipe pre-structured JSON directly to `render`):

```bash
node <skill-dir>/scripts/significant-decisions.mjs recover --base <base> [--checkout <checkout>] --ledger <ledger>
node <skill-dir>/scripts/significant-decisions.mjs render --base <base> [--checkout <checkout>]
```

Compose the description in memory (omitting `## Significant decisions` when `render` outputs nothing,
or replacing any prior `## Significant decisions` section in place on refresh), then validate the
composed Markdown on stdin **before** writing `output`:

```bash
node <skill-dir>/scripts/significant-decisions.mjs validate --base <base> [--checkout <checkout>]
```

Only after step-1 validation passes, write `output` (or refresh an already-written `output` file in
place by piping JSON on stdin to
`node <skill-dir>/scripts/significant-decisions.mjs upsert --body <output> --base <base> [--checkout <checkout>]`).

`render`, `upsert` and `validate` need `--base` whenever entries exist: pins are checked against
git's `<base>..HEAD` only (`--head` merely asserts the checkout HEAD; payload `head`/`validCommits`
are ignored). A pin is an entry's `commit`, which `render` writes as its own last `Commit:` line for
decisions and models alike, as a full SHA; `validate` reads only that line, so a commit cited in Evidence
or Results stays evidence.

Stale or missing commit pins, duplicate entries, or missing required fields exit non-zero: end
immediately with `blocked: malformed significant decisions` without writing `output`. Never rerun
missing or stale checks here; verification loops belong to the caller.
