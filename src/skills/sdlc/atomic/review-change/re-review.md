# Re-review

Read when `since` is passed. The run reviews only what changed after `since`, and settles the findings the
previous round left. Each section below changes the step of `SKILL.md` it names.

## 1. Preconditions

In this order, as precondition 6, ending the run at the first that fails:

1. `git merge-base --is-ancestor <since> HEAD` fails, or `since` does not resolve:
   `blocked: since is not in history`.
2. `ledger.mjs parse` rejects the `ledger`: `blocked: malformed ledger`. It rejects a malformed block, and an
   `Outcome:` line that disagrees with the findings.

## 2. Gather

The diff command is `git diff <since>..HEAD`, and the changed files are those it lists. The round of this
run is the highest `Round` in the parsed `ledger` plus one. When `since` is `HEAD` the diff is empty:
nothing new is reviewed and the run only settles the ledger.

## 3. Review

Each reviewer also gets the ledger's findings (ID, location, summary) and the three rules below, and
nothing of what the implementer wrote in `Status` or `Reason`.

**Scope.** Reviewers read `git diff <since>..HEAD` and the ledger, nothing else of the earlier code except
what they must open to judge a changed line. A line the earlier rounds already reviewed and the
implementer did not touch is not reviewed again.

**Each finding once.** A finding already in the ledger, open or closed, stands as the ledger has it: this
round reports only findings the ledger does not hold, however it would word them.

**Name the class.** A reviewer names the *class* of a bug, not one line of it: "the loop bound is
unchecked wherever a list is indexed", with the other places in the changes since `since` that share it.
One finding then covers every instance, so the implementer fixes the class in one round rather than one
line per round.

## 4. Validate

A candidate that restates a finding already in the ledger, open or closed, is dropped before validation:
the reviewer does not report it, and a validator that finds one rejects it. Each validator is also given
the ledger's findings.

**Settling the ledger.** Every finding already in the ledger is judged by its status, by a fresh-context
validator each, started with the new-candidate validators and told the verbatim rule of step 3. Unlike the
reviewers, these validators are given the finding's `Status` and `Reason`, since they judge them:

- `fixed`: closed only if the diff since `since` shows the fix. The validator reads the changed code at
  `HEAD` and answers `confirmed` only when the code at the finding's location, or wherever the fix moved
  it, no longer has the defect. A claim with no matching change stays open.
- `answered`: closed only if the validator accepts the `Reason`: it holds against the code, the spec and
  the standards. A reason that restates the claim, or that the code contradicts, stays open.
- `none`: stays open. A finding the implementer left without a status is not closed by silence.
- `escalated`: stays open. It is for whoever handles it outside this review.
- A finding already `closed` stays closed.

A finding that closes gets `Verdict: closed` and `Round:` this round; one that stays open keeps its round.
The `Status` and `Reason` columns are copied unchanged, since the implementer owns them, and no finding is
ever removed.

## 6. Ledger

New findings continue after the highest ID in the ledger, with `Round:` this round, and the ledger written
is the previous one with this round's changes applied. Pass the previous ledger too, so the script checks
that this round changed only what a review owns:

```bash
node <skill-dir>/scripts/ledger.mjs render --output <output> --before <ledger> <<'JSON'
[ ...the findings... ]
JSON
```

With `--before`, the script refuses to write `output` when this round changed a column a review does not
own: a `Status` or `Reason` edited, a finding removed, a finding closed without a `fixed` or `answered`
status, a finding reopened, or a round changed with no verdict change. `ledger.mjs check --by implementer`
is what the caller runs on the implementer's edit.

## 7. Report

Add one line saying how many findings this round closed and how many stay open.
