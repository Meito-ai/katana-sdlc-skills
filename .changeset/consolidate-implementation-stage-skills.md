---
"katana-sdlc-skills": minor
---

Consolidate implementation-stage skills and migrate `implement-issue` to inline-first I/O:

- `draft-design` now triages whether design is already settled (returning `Design: settled` with its rationale inline by default, or writing to an optional `output` path) and folds formal modelling into its disclosed `model.md` sibling, replacing `triage-design` and `formal-model`.
- `build-issue` now absorbs optional pre-code ADR commits (when `adr-conventions` is passed) and post-build knowledge-base doc commits (when `knowledge-base` is passed) and returns its build report inline by default (with an optional `output` path), replacing `record-adrs` and `update-docs`.
- `verify-change` makes `criteria` optional unless `evidence` is passed and accepts inline text or a file path; `review-change`, `address-findings`, and `open-pr` accept inline text or file paths for short spec/design inputs while keeping mandatory file/directory ports for ledgers, verification reports, e2e evidence, and PR bodies.
- `implement-issue` drops the temporary pickup folder and duplicate intermediate issue/PRD/criteria files, keeping branch-scoped run state only for formal models, verification reports, e2e evidence, multi-round review ledgers, reviewed commit SHAs, and PR bodies.
- Run `/setup-katana-skills` after upgrading to migrate removed `triage-design`, `formal-model`, `record-adrs`, and `update-docs` pins in `apm.yml` automatically.
