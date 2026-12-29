# Cut pass

One question about a finished change:

> What can go while every criterion still holds?

Skip the pass for a trivial change: a typo, formatting, comment, dependency bump or docs-only edit that touches
no behaviour, contract, state or architecture. A small diff isn't a trivial one.

1. **Ask a fresh reviewer.** Start a sub-agent with a fresh context. Give it the committed diff (`base...HEAD`
   of every changed repo), the original request or spec, the question and the [rules](#rules). It proposes cuts
   and edits nothing. If the client can't start one, answer the question yourself and say so in the result.
2. **Settle every proposal.** Make the cut, or reject it with a reason. None stays open as an optional
   suggestion.
3. **Check the shorter version.** After any cut, commit, re-run the required checks and review the new `HEAD`
   against every criterion (in `implement-issue`, its last `code-review` run does this). Restore any behaviour
   the change turns out to need, and check again. The pass runs once: a restored cut doesn't start another.
   When nothing was cut, the completed checks and reviews stand: don't repeat them.
4. **State the result** in a line or two starting with `**Cut pass:**`: what went, that there was nothing to
   cut, or why the pass was skipped. It goes in the PR description, outside the `visual-pr` block and in place
   of an earlier result, or in a headless worker's summary.

## Rules

- **Scope.** Everything the change added or edited: code, tests, evals, docs, and prose such as skills. Leave
  the rest of the repo as it is.
- **One home.** When the change states a rule or implements logic in two places, keep one and have the other
  refer to it. Where each place must work without the other, both stay and say the same thing.
- **Keep what the change needs**, however removable it looks: validation, error handling, security,
  accessibility and regression coverage.
