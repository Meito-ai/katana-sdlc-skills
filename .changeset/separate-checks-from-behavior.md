---
"katana-sdlc-skills": minor
---

- New `check-change` runs the implementer's checks: the required commands, configured mutation testing and the changed eval scenarios. It reuses current results, failures included, and writes a commit-stamped report.
- New `verify-behavior` is the independent verifier's step. It observes criteria, affected map journeys and feature runs in the running product, and it copies the build's scripted results without rerunning them.
- `verify-change` keeps its `combined`, `e2e-only` and `features-only` calls and runs each one through `check-change` or `verify-behavior`. Install both alongside it.
- `implement-issue` hands a build off only once `rounds.mjs ready` finds the checks report clean and passing at the pinned commit. When two fresh workers are available, review runs beside runtime verification (`review-change` with `evidence-pending: yes`) and is then reconciled against the final report. `rounds.mjs route` and `open-pr` refuse the preliminary ledger.
