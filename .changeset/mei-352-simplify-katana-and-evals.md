---
"katana-sdlc-skills": minor
---

Breaking release simplifying Katana from 36 to 22 purpose-organized skills:

- **Reorganized SDLC skill paths by purpose:** moved surviving SDLC skills from `src/skills/sdlc/{flows,atomic,adapters,utilities}/` to `src/skills/sdlc/{planning,design,delivery,workspace,tracker}/`, removing the `atomic`/`flow` split, mandatory `Inputs`/`Outputs`/`Results` schemas, last-line result tokens, run folders, ledgers, attempt counters, and persisted timers.
- **Rewrote delivery and design skills and added `security-review`:**
  - `implement-issue` now handles a direct request, single ticket, or whole spec (interactively or as a bounded headless worker in orchestrators such as Warp), reusing upstream `tdd`, `diagnosing-bugs`, and `code-review` from `mattpocock/skills` (`>= v1.3.2`) and recording one ADR per new significant approved decision.
  - `security-review` adds targeted, diff-grounded security review for changes affecting authn/authz, secrets, cryptography, untrusted input, queries, shell execution, endpoints, trust boundaries, CI/infra privileges, or security-sensitive dependencies.
  - `tech-design` folds in `triage-tech-design` and `draft-design`, skipping interruptions for routine patterns and requiring human approval before coding on significant open choices.
  - `open-pr` folds in PR monitoring and in-scope CI/feedback repair from `repair-pr` and `assess-pr`, preserves human edits via `visual-pr`, supports GitHub and GitLab plus description-only mode without host CLIs, and uses a minimal stateless guard before modifying an existing PR.
- **Consolidated planning skills:** folded `triage-request` into `intake`, `reproduce-bug` into `bug-intake`, and `draft-slices` into `slice-spec`, while preserving discovery, specification, prioritization, and slicing workflows across `intake`, `bug-intake`, `build-up-spec`, `draft-spec`, `outcome-framing`, `wsjf`, `slice-spec`, `survey-area`, and `check-ready`.
- **Retired 15 skills:** removed `build-issue`, `check-change`, `review-change`, `address-findings`, `verify-change`, `verify-behavior`, `create-verification-map`, `maintain-verification-map`, `repair-pr`, `assess-pr`, `triage-tech-design`, `draft-design`, `triage-request`, `draft-slices`, and `reproduce-bug`.
- **Upgrade action:** update `setup-katana-skills` and run `/setup-katana-skills` to migrate pinned paths, remove retired pins and obsolete Katana hooks, and add `engineering/code-review` to your `mattpocock/skills` union pin. Consumer-authored verification maps, ADRs, tests, and runbooks are preserved untouched.
