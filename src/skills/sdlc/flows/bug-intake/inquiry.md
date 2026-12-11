# The inquiry

Applies in step 6 ([SKILL.md](SKILL.md) bindings apply).

## Build one numbered inquiry

Collect every missing fact (naming the fact, how to get it, and recommended answer if any):
- Questions from `reproduce-bug`'s triage notes (`insufficient detail` / `failed`; after `failed`, ask about
  every condition that may differ from the report, naming any `## Already works` match as likely cause).
- All criteria placeholders (grouped in one question).
- Any unsourced expected behaviour (recommend the drafted one).
- Every `(provisional)` line left in `decisions` (question, options, chosen default).

## Ask or post

- **Interactive**: ask in conversation; add answers to `decisions` (replacing `(provisional)` lines) and
  rerun from step 4 until resolved or user says proceed (publish with placeholders + `needs-info` + notes).
- **Unattended**: post as triage notes (**Comment**) with `needs-info`.

**Triage notes format**: `## Triage notes` (after confirmed repro, head with
`**Reproduction:** confirmed, <date>.`) and a numbered `**What we still need from you:**` list (posted in
step 7).

## An answer says it is intended

Only a person's explicit confirmation (live or resumed reply — never a recommendation, `(provisional)` line,
or failed repro) closes as `wontfix`:

1. Append `Is the reported behaviour intended? -> yes (<who answered>)` to `decisions`.
2. For a tracker item: **Comment** the answer, why it is intended, date, and `Closed as wontfix`; apply
   `wontfix` via `label-map` (**Labels**, creating if missing, + **Update an item**); close it; move per
   [moves.md](moves.md); report comment link.
3. For free text: stop and report the reason.
