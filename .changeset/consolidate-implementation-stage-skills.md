---
"katana-sdlc-skills": minor
---

`draft-design`, `build-issue`, `check-ready`, `verify-change`, `review-change`, `address-findings`, `open-pr`, and `implement-issue` now consolidate the implementation-stage skills and switch short inputs and outputs to inline-first I/O:

- `draft-design` now triages whether design is already settled (returning `Design: settled` with its rationale inline by default, or to an optional `output` path) and handles optional formal modelling directly, replacing `triage-design` and `formal-model`.
- `build-issue` now handles optional pre-code ADR commits (`adr-conventions`) and post-build knowledge-base doc updates (`knowledge-base`) as distinct commits and returns its build report inline by default (with an optional `output` path), replacing `record-adrs` and `update-docs`.
- `check-ready` now accepts inline text or file paths for its inputs and returns its readiness report inline by default (with an optional `output` path).
- `verify-change` makes `criteria` optional unless `evidence` is passed and accepts inline text or a file path; `review-change`, `address-findings`, and `open-pr` accept inline text or file paths for short spec/design inputs while keeping file/directory ports for ledgers, verification reports, e2e evidence, and PR bodies.
- `implement-issue` drops the temporary pickup folder and intermediate issue/PRD/criteria files, keeping branch-scoped disk state only for formal models, verification reports, e2e evidence, multi-round review ledgers, reviewed commit SHAs, and PR bodies.
- After upgrading, run `/setup-katana-skills` to migrate removed `triage-design`, `formal-model`, `record-adrs`, and `update-docs` pins in `apm.yml` automatically.
