# An unconfirmed reproduction

Read this when `reproduce-bug` reports `insufficient detail` or `failed`: step 6 draws up the issue
and the triage notes. [SKILL.md](SKILL.md)'s passing of results applies.

Either way, step 6 asks the inquiry ([inquiry.md](inquiry.md)): after `failed` it asks even
when the bug looks clear, and offers no stop (the person running the flow can still tell it to proceed).

Run `draft-spec` as step 5 does, with `reproduce-bug`'s triage notes as `triage-notes`. With the reproduction it receives not confirmed,
it writes the unconfirmed form:

- `Current behaviour` is the restated report, headed `Unconfirmed:`.
- The `Severity:` line is the level the report describes, or a placeholder.
- Every criterion that depends on a missing fact keeps its placeholder.
- Its `labels` plan holds `needs-info`.

Once someone answers, the run resumes as [resuming.md](resuming.md) says.
