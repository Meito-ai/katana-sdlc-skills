# Re-review

Applies when `since` is passed. Reviews only changes after `since` and settles prior findings. Each section
below overrides the matching step in `SKILL.md`.

## 1. Preconditions

As precondition 6, in order:

1. `git merge-base --is-ancestor <since> HEAD` fails (or `since` does not resolve) ->
   `blocked: since is not in history`.
2. `ledger.mjs parse --input <ledger>` fails -> `blocked: malformed ledger` (a preliminary ledger is
   parsed per [preliminary.md](preliminary.md#reconcile)).

## 2. Gather

Use `git diff <since>..HEAD` and its changed files. Use the caller's `round` for the summary; when
absent, label it unavailable rather than infer it from ledger entries. For new ledger entries use
max `Round` in `ledger` + 1 (with 1 as the max for an empty ledger). If `since` equals `HEAD`, skip new diff review and settle
existing findings. In every case review the current cross-repo scope and newly observed evidence,
including previously unavailable refs, and deliver coverage stamped with HEAD.

Select axes from the diff, fresh evidence and affected contracts. Report each applicable axis as
selected or skipped with its reason; if impact is uncertain select every applicable axis. An absent
spec still skips Spec. A changed counterpart or new evidence can select an axis even with unchanged
HEAD: inspect that evidence and coverage, but do not inspect an empty diff again.

## 3. Review

Give each reviewer prior ID, repo when named, location, summary and evidence. Omit `Status` and `Reason`.

- **Scope**: inspect `git diff <since>..HEAD` and the ledger; open earlier code only as needed to judge a
  changed line. Skip untouched lines already reviewed.
- **Each finding once**: report new defects and independently confirmed regressions of closed findings.
  Settle existing open findings by ID.
- **Name the class**: for a discovered cause, search all of `since..HEAD` and return one claim per
  instance. Reuse the earlier rule and cause wording where it still applies. Name related prior IDs
  in the evidence, even when the new claim is at a different location or replaces a closed claim.

## 4. Validate

Drop candidates restating an open finding or a closed one without a new regression before validation; pass the ledger to every validator
so duplicates are rejected.

**Settle existing findings**: select the open claims with
`node <skill-dir>/scripts/ledger.mjs outstanding --input <ledger>`. Launch one fresh-context validator
per selected claim (in parallel with new validators, with step 3's verbatim rule), given its `Status`
and `Reason`. Never dispatch a validator solely to settle an already closed finding:

- `fixed`: close only if `HEAD` at the finding's location (or moved code) fixes the defect in `since..HEAD`;
  unbacked claims stay open.
- `answered`: close only if `Reason` holds against code, spec, and standards; restatements or contradicted
  claims stay open.
- `none` or `escalated`: stays open.
- Already `closed`: copy the entire entry unchanged. A suspected recurrence is a new candidate and
  needs independent confirmation; if confirmed, assign a new ID and link it to the closed ID.

Newly closed findings get `Verdict: closed` and the new ledger round; open ones keep their prior round. Copy
`Status` and `Reason` unchanged and never delete findings.

## 6. Ledger

Number new findings after the highest prior ID (using the new ledger round) and render with `--before <ledger>` so
`ledger.mjs` enforces ownership rules:

```bash
node <skill-dir>/scripts/ledger.mjs render --output <output> --before <ledger> <<'JSON'
[ ...findings... ]
JSON
```

(Callers validate implementer edits with `ledger.mjs check --by implementer`.)

## 7. Report

Append one line stating how many findings closed this round and how many remain open.
Return a review summary keyed by the current round and reviewed SHA (or each repo and handoff head).
List selected and skipped axes with reasons; count actual validator dispatches separately for prior
claims and new candidates, below the total's own `Validator dispatches:` line. For each new finding ID report exactly one origin and its supporting
revision, prior finding ID or observation: `introduced-by-fix`, `regression-of-closed-finding`,
`previously-missed`, or `new-evidence`. A regression must name the closed ID. Count new Important
or decision-needed blockers by origin. Return observations to the caller even when unattended; do not
add fields to the ledger. Report elapsed review and validation stage durations measured at their actual
start and finish, marking estimates and unavailable values explicitly. Do not infer duration from
file timestamps.
