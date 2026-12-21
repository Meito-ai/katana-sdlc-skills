---
"katana-sdlc-skills": patch
---

- `tech-design` now checks whether existing codebase behavior, platform features, or installed dependencies already meet approved requirements safely before adding complexity, weighs whole-change maintenance burden across code, tests, and evals, and names the specific requirement or risk a simpler approach misses when recommending a more complex option (while keeping routine decisions automatic).
- `implement-issue` now prioritizes the simplest complete solution across code, tests, and evals: checking suitable project code, platform features, and installed dependencies first, preferring a direct implementation when reuse would be unsafe or harder to maintain, avoiding speculative abstractions, retaining required validation, error handling, security, accessibility, and regression coverage, and fixing shared causes once across affected callers while preserving caller-specific behavior.
- `open-pr` now checks affected callers before repairing in-scope CI or review findings and applies the simplest complete fix across code, tests, and evals, fixing a shared cause once when appropriate while preserving caller-specific behavior, approved scope, and required safeguards.
