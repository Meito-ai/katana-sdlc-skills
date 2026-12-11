# Severity

A bug's `Severity:` line rates what breaks when the bug fires, as the reproduction showed it:

| Level | Situation |
|---|---|
| **Critical** | data is lost or corrupted, access control is bypassed, or the product can't be used at all, with no workaround |
| **High** | a core workflow fails for whoever reaches it, with no workaround |
| **Medium** | a workflow fails but a workaround exists, or a feature outside the core workflows fails |
| **Low** | the result is correct; only its presentation or wording is wrong |

The level measures what breaks, and only that. Who hits the bug and how often is its **reach**,
written beside the level: a Critical bug that one account hits is still Critical, and `wsjf` scores
the reach as value.

The line reads `Severity: <level>. Reach: <who hits it>. <one-line rationale>.`, for example
`Severity: High. Reach: every user who exports a report. The export fails and nothing else produces
the file.`
