# Re-review

Applies when `since` is passed. Reviews only changes after `since` and settles prior findings. Each section
below overrides the matching step in `SKILL.md`.

## 1. Preconditions

As precondition 6, in order:

1. `git merge-base --is-ancestor <since> HEAD` fails (or `since` does not resolve) ->
   `blocked: since is not in history`.
2. `ledger.mjs parse --input <ledger>` fails -> `blocked: malformed ledger`.

## 2. Gather

Use `git diff <since>..HEAD` and its changed files. Current round = max `Round` in `ledger` + 1
(with 1 as the max for an empty ledger). If `since` equals `HEAD`, skip new diff review and settle
existing findings. In every case review the current cross-repo scope and newly observed evidence,
including previously unavailable refs, and deliver coverage stamped with HEAD.

## 3. Review

Give each reviewer the existing findings (ID, location, summary — never `Status` or `Reason`) plus:

- **Scope**: inspect `git diff <since>..HEAD` and the ledger; open earlier code only as needed to judge a
  changed line. Skip untouched lines already reviewed.
- **Each finding once**: report new defects and independently confirmed regressions of closed findings.
  Settle existing open findings by ID.
- **Name the class**: report the defect *class* and every instance in `since..HEAD` in one finding so the
  implementer fixes the class in one round.

## 4. Validate

Drop candidates restating an open finding or a closed one without a new regression before validation; pass the ledger to every validator
so duplicates are rejected.

**Settle existing findings**: launch one fresh-context validator per prior finding (in parallel with new
validators, with step 3's verbatim rule), given its `Status` and `Reason`:

- `fixed`: close only if `HEAD` at the finding's location (or moved code) fixes the defect in `since..HEAD`;
  unbacked claims stay open.
- `answered`: close only if `Reason` holds against code, spec, and standards; restatements or contradicted
  claims stay open.
- `none` or `escalated`: stays open.
- Already `closed`: stays closed.

Closed findings get `Verdict: closed` and `Round:` this round; open ones keep their prior round. Copy
`Status` and `Reason` unchanged and never delete findings.

## 6. Ledger

Number new findings after the highest prior ID (`Round:` this round) and render with `--before <ledger>` so
`ledger.mjs` enforces ownership rules:

```bash
node <skill-dir>/scripts/ledger.mjs render --output <output> --before <ledger> <<'JSON'
[ ...findings... ]
JSON
```

(Callers validate implementer edits with `ledger.mjs check --by implementer`.)

## 7. Report

Append one line stating how many findings closed this round and how many remain open.
