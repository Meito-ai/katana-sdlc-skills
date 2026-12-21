# Severity

Rates what breaks when the bug fires (from reproduction), independent of reach:

| Level | Situation |
|---|---|
| **Critical** | Data loss/corruption, access-control bypass, or unusable product; no workaround |
| **High** | Core workflow fails for whoever hits it; no workaround |
| **Medium** | Workflow fails with workaround, or non-core workflow fails |
| **Low** | Correct result; presentation/wording wrong |

Format: `Severity: <level>. Reach: <who hits it>. <one-line rationale>.` (e.g., `Severity: High. Reach:
every user who exports a report. Export fails with no workaround.`). Reach is scored separately as value
when `wsjf` is installed.
