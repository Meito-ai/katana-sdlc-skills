---
"katana-sdlc-skills": patch
---

- `verify-change` now reads the verification map at the merge base as well as at HEAD and compares the two by feature and case ID, so a change cannot weaken its own checks. Removed features or cases, a disabled pointer and altered assertions are listed in `## Evidence`. Without an approving source, the base expectation is checked and a violation is a `fail`. An authorization that cannot be settled is a `gap` with both versions. An unreadable base map is a `gap`, and a pack new at HEAD says no baseline exists.
- `verify-change` selects regression journeys from both map versions, including consumers of a shared dependency that the change removed from a feature file. When impact is uncertain (dependency manifests, pack helpers or a surface runbook changed), it widens to the affected surface or the full map and records why.
- `verify-change` takes a new optional `approvals` input: the approved issue, PRD and ADRs that may authorize a changed expectation alongside `criteria`. `implement-issue` passes it to the verifier. Other orchestrators should pass the same documents, or an intended expectation change made without an approving criterion reports `fail`.
