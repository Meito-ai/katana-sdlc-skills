# An unconfirmed reproduction

Read this when `reproduce-bug` reports `insufficient detail` or `failed`: step 6 draws up the issue
and the triage notes. [SKILL.md](SKILL.md)'s bindings and routing apply.

`insufficient detail` publishes: step 7 writes the issue with `needs-info` and the triage notes, and
nothing is asked. After `failed`, the spec gate opens, and its first round offers the user two picks:
_ask the reporter_, which publishes as `insufficient detail` does, or _stop_ (for a tracker item, offer
to post what was tried, as a **Comment**). Append the pick to the decisions file.

Run `draft-issue` as step 5 does, with `triage-notes`. With the reproduction it receives not confirmed,
it writes the unconfirmed form:

- `Current behaviour` is the restated report, headed `Unconfirmed:`.
- The `Severity:` line is the level the report describes, or a placeholder.
- Every criterion that depends on a missing fact keeps its placeholder.
- Its `labels` plan holds `needs-info`.

After a failed reproduction, every condition that may differ from the reporter's gets a question in
the triage notes. Once the reporter answers, the run resumes as [resuming.md](resuming.md) says.
