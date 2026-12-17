---
"katana-sdlc-skills": patch
---

`implement-issue` and `address-findings` now track fix-cycle measurements and prevent repeated failed corrections:

- `implement-issue` validates each round's measurements, stage dispatch and return times, finding origins and reviewed commit pins before completing a round, withholding completion on missing or inconsistent records while accepting valid round 0 runs, failures before review and justified unavailable observations.
- `implement-issue` runs recurrence reassessment before cycle 2 and cycle 3 edits (including on resume), matching blockers across prior open and closed findings, replacement IDs, locations and repositories, reusing valid assessments at matching pins and stopping terminally on approved-scope conflicts.
- `address-findings` allows up to three in-scope correction attempts per defect class per outer cycle (counting the first attempt and recovering consumed attempts across retries, replacement IDs and owning repositories), requires passing final targeted checks before marking a fix as fixed, and escalates exhaustion or scope conflicts while preserving unrelated work and prior commits.
