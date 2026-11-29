---
"katana-sdlc-skills": patch
---

New atomic skill `address-findings`: gives each open finding of a `review-change` ledger a fix commit, or
an `answered` or `escalated` status with a reason. Nothing calls it yet; call it directly or from your
own orchestrator.

- **Decision-needed findings are escalated**, never fixed or answered, with the options and a recommendation.
- **Verdicts are never touched**: only the reviewer closes a finding. A bundled dependency-free script
  writes the Status and Reason columns and refuses anything else.
- **No ledger** means `blocked: missing ledger`.
- **Setup:** `/setup-katana-skills` offers it. Rerun it to install `address-findings`.
