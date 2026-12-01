---
"katana-sdlc-skills": patch
---

`address-findings` is a new atomic skill: it gives each open finding of a `review-change` ledger a fix commit, or
an `answered` or `escalated` status with a reason. Nothing calls it yet; call it directly or from your
own orchestrator.

- **Decision-needed findings are escalated**, never fixed or answered, with the options and a recommendation.
- **Verdicts are never touched**: only the reviewer closes a finding. A bundled dependency-free script
  writes the Status and Reason columns and refuses anything else.
- **Writes the addressed ledger to the `output` path you pass**, never over the ledger it read, and
  stages only the files each fix changed.
- **No ledger** means `blocked: missing ledger`.
- **Needs `review-change`**, whose ledger it reads.
