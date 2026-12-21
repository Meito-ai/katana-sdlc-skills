---
"katana-sdlc-skills": patch
---

`tech-design`, `implement-issue`, and `open-pr` now apply the simplest complete solution principle across design, implementation, and PR repairs:

- `tech-design` checks whether existing codebase behavior, platform features, or installed dependencies already meet approved requirements safely before adding complexity, weighs whole-change maintenance burden across code, tests, and evals, and names the specific requirement or risk a simpler approach misses when recommending a more complex option (while keeping routine decisions automatic).
- `implement-issue` checks suitable project code, platform features, and installed dependencies first, chooses a direct implementation when reuse would be unsafe or harder to maintain, omits speculative abstractions, retains required validation, error handling, security, accessibility, and regression coverage across code, tests, and evals, and fixes shared causes once across affected callers while preserving caller-specific behavior and approved scope.
- `open-pr` checks affected callers before repairing in-scope CI or review findings and applies the simplest complete fix across code, tests, and evals, fixing a shared cause once when appropriate while preserving caller-specific behavior, approved scope, and required safeguards.
