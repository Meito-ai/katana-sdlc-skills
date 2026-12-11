---
"katana-sdlc-skills": minor
---

`setup-katana-skills` now migrates every moved, merged, and retired SDLC skill path in one run, and the SDLC skills ship with updated inline-first contracts and shorter prompts. Run `/setup-katana-skills` after upgrading to rewrite your `apm.yml` pins automatically:

| Old `<path>` | New `<path>` | Change |
|---|---|---|
| `sdlc/flows/issue-tracker` | `sdlc/adapters/issue-tracker` | Moved from `flows/` to `adapters/` |
| `sdlc/flows/bare-clone-workflow` | `sdlc/utilities/bare-clone-workflow` | Moved from `flows/` to `utilities/` |
| `sdlc/flows/branch-shutdown` | `sdlc/utilities/branch-shutdown` | Moved from `flows/` to `utilities/` |
| `sdlc/atomic/triage-design` | `sdlc/atomic/draft-design` | Merged into `draft-design` (`Design: settled` inline return) |
| `sdlc/atomic/formal-model` | `sdlc/atomic/draft-design` | Folded into `draft-design` (optional `model` directory port) |
| `sdlc/atomic/record-adrs` | `sdlc/atomic/build-issue` | Folded into `build-issue` (optional `adr-conventions` / `approved-adrs`) |
| `sdlc/atomic/update-docs` | `sdlc/atomic/build-issue` | Folded into `build-issue` (optional `knowledge-base`) |
| `sdlc/atomic/draft-prd` | `sdlc/atomic/draft-spec` | Merged into `draft-spec` (`level: epic`) |
| `sdlc/atomic/draft-issue` | `sdlc/atomic/draft-spec` | Merged into `draft-spec` (`level: issue`) |
| `sdlc/atomic/restate-input` | _(removed; folded into `build-up-spec` and `bug-intake`)_ | Folded directly into calling flows |

For custom orchestrator callers:

- `survey-area`, `check-ready`, `triage-request`, `reproduce-bug`, `draft-design`, and `build-issue` return structured text inline by default (`done`) and write a file only when passed an optional `output` (or `triage-notes`) path; short text inputs across atomic skills accept inline text or a file path.
- `draft-spec` replaces `draft-prd` and `draft-issue` (`level: issue | epic`, `parent-prd` and `current` inputs, inline label plan and grounding report); `verify-change` makes `criteria` optional unless `evidence` is passed; `reproduce-bug` drops `reporter`; `issue-tracker` and `setup-katana-skills` drop `Triage owner:`.
