---
"katana-sdlc-skills": patch
---

`implement-issue` and `address-findings` now track fix-cycle measurements and prevent repeated failed corrections:

- `implement-issue` validates each round's measurements, stage dispatch/return times, finding origins and reviewed commit pins in `attempts.md` via `rounds.mjs complete` before writing the completion marker, withholding completion on missing or inconsistent records while accepting valid round 0 runs, failures before review and justified unavailable observations.
- `implement-issue` runs recurrence reassessment before cycle 2 and cycle 3 edits (including on resume) via `rounds.mjs reassess`, matching blockers across open and closed findings, replacement IDs, locations and repos, reusing valid assessments at matching pins and stopping terminally on approved-scope conflicts.
- `address-findings` permits up to three in-scope correction attempts per defect class per outer cycle (counting attempt 1 and recovering consumed attempts from `history` and `cycle` via `address.mjs attempts`, even under replacement IDs and across owning repos), requires passing final targeted checks before marking a fix as fixed, and escalates exhaustion or scope conflicts while preserving unrelated work and prior commits.
