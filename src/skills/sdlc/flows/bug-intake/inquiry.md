# The inquiry

Applies in step 6 ([SKILL.md](SKILL.md) bindings apply).

## Build one numbered inquiry

- **After `not run`**: ask nothing about the outage. Offer **retry later** (post triage notes with
  `needs-info` and rerun once the unreachable system is back) or **go ahead** (build without a confirmed
  reproduction), plus any open criteria placeholders, unsourced expected behaviour, or `(provisional)`
  decisions below.
- **After `insufficient detail` or `failed`**: collect every missing fact (naming the fact, how to get it,
  and recommended answer if any) and add the option to **go ahead** without a confirmed reproduction:
  - Questions from `reproduce-bug`'s triage notes (`insufficient detail` / `failed`; after `failed`, ask
    about every condition that may differ from the report, naming any `## Already works` match as likely
    cause).
  - All criteria placeholders (grouped in one question).
  - Any unsourced expected behaviour (recommend the drafted one).
  - Every `(provisional)` line left in `decisions` (question, options, chosen default).

## Ask or post

- **Interactive**: ask in conversation per [interview.md](interview.md) and add answers to `decisions` (replacing `(provisional)` lines).
  - On a valid go-ahead ([Go-ahead rule](SKILL.md#passing-results)), record it in `decisions` and go to
    step 5.
  - When the user chooses **retry later** (after `not run`), publish with `needs-info` and triage notes.
  - Otherwise rerun from step 4 until resolved, a valid go-ahead advances to step 5, or the user says
    proceed (publish with placeholders + `needs-info` + notes).
- **Unattended**: post as triage notes (**Comment**) with `needs-info` (per the
  [Go-ahead rule](SKILL.md#passing-results), unattended runs never grant a go-ahead). After `not run`, post
  the `not run` triage notes (asking nothing about the outage) telling the reader to reply `"go ahead"` to
  build without a confirmed reproduction or to rerun `/bug-intake <id>` once the system is back.

**Triage notes format**: `## Triage notes` (after confirmed repro, head with
`**Reproduction:** confirmed, <date>.`; after `not run`, head with `**Reproduction:** not run, <date>.`,
include `**Next steps:**` with reply `"go ahead"` or rerun `/bug-intake <id>` once the system is back, and
include a numbered `**What we still need from you:**` list only if non-outage gaps such as placeholder
expected behaviour remain; otherwise include the numbered `**What we still need from you:**` list). Posted
in step 7.

## An answer says it is intended

Only a person's explicit confirmation (live or resumed reply — never a recommendation, `(provisional)` line,
or failed repro) closes as `wontfix`:

1. Append `Is the reported behaviour intended? -> yes (<who answered>)` to `decisions`.
2. For a tracker item: **Comment** the answer, why it is intended, date, and `Closed as wontfix`; apply
   `wontfix` via `label-map` (**Labels**, creating if missing, + **Update an item**); close it; move per
   [moves.md](moves.md); report comment link.
3. For free text: stop and report the reason.
