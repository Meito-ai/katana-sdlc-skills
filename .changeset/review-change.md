---
"katana-sdlc-skills": patch
---

New atomic skill `review-change`: reviews a committed change in one round and writes a findings ledger.
Nothing calls it yet; call it directly or from your own orchestrator.

- **Four axes**, side by side: Spec, Standards (including the accepted ADRs and those proposed on the
  branch), Correctness and Security. Each runs in its own fresh-context sub-agent, and every finding is
  confirmed by a fresh-context validator before it is reported. No sub-agents means
  `blocked: needs sub-agents`.
- **Labels**: each finding is Important, Nit (five at most) or Pre-existing, and a finding whose fix
  needs a choice nobody settled is marked decision-needed. Style-only findings are dropped.
- **Refuses stale input**: `blocked: verification is stale` when the `verify-change` report was not
  stamped with the current commit.
- **Ledger**, written to the `output` path you pass and never to the previous round's ledger: one fixed
  block per finding, read and written by a bundled dependency-free script.
- **Setup:** `/setup-katana-skills` offers it. Rerun it to install `review-change`.
