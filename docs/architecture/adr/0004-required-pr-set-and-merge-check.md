# 4. The required PR set lives in issue comments, checked by `check-merge`

Status: accepted, 2026-12-27

## Context

An issue may need several PRs across repos. Moving it when the first one merges hides unfinished work. The
merge usually happens after the agent session ended, so another session must be able to read what was
required, including PRs that were never opened.

## Decision

`open-pr` appends the required set to the issue as comments: repo, PR and intended base. Records are never
edited, and the newest one written by the connection's own account counts. Dropping a PR or changing its
base needs a line naming the person who confirmed it. Other people's comments can add work but never remove
or replace it, so a stranger cannot complete the set by posting an unrelated merged PR.
After the move, `check-merge` repeats the record with a `Moved:` line. An issue QA sends back therefore stays
put until a new PR starts a new record. A separate
`check-merge` skill reads the set, checks live host state through a read-only script, rechecks the issue and
moves it once. It runs by hand or from `open-pr`; nothing runs in the background.

## Alternatives

- **A section in the issue body**: a rewrite can overwrite a human edit, and many trackers cannot guard it.
- **Cross-links in PR descriptions only**: cannot show a PR that is missing.
- **More steps in `open-pr`**: the check is also needed long after a watch ends, and `open-pr` is near its
  word budget.
- **Instructions without a script**: offline tests could not cover a retargeted, reopened or unreadable PR.

## Consequences

Issues gain a comment per change to the set, only when `merged` names a state. A tracker without a
conditional move leaves a small window between the recheck and the move, which the report states. A revert
after the merge is not detected.
