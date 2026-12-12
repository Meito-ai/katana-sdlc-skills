# An unconfirmed reproduction

Applies when `reproduce-bug` returns `not run`, `insufficient detail` or `failed` without a valid go-ahead
([SKILL.md](SKILL.md#passing-results)). Always run [inquiry.md](inquiry.md) (after `failed`, ask even if
clear, unless the user explicitly says proceed or gives a go-ahead).

Run `draft-spec` as in step 5 with `reproduce-bug`'s `triage-notes` (produces unconfirmed form:
`Unconfirmed:` restated report in `Current behaviour`, reported `Severity:` or placeholder, placeholders on
unverified criteria, and `needs-info` label). Resume later per [resuming.md](resuming.md).
