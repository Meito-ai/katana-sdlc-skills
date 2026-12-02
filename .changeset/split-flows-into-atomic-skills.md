---
"katana-sdlc-skills": minor
---

`implement-issue`, `build-up-spec`, `bug-intake` and `slice-spec` now run every step through an atomic
skill, so an orchestrator can run each step on its own, unattended. The gates you see stay the same.

- **Fourteen new atomic skills**: `check-ready`, `triage-design`, `draft-design`, `formal-model`,
  `record-adrs`, `build-issue`, `update-docs` and `open-pr` for `implement-issue`; `survey-area`,
  `restate-input`, `reproduce-bug`, `draft-prd`, `draft-issue` and `draft-slices` for the intake flows.
  Each takes its inputs as files, writes its outputs to the paths it is given, and ends `done`,
  `decision needed` or `blocked`.
- **The templates moved**: the issue template, the EARS rules and the severity table now live in
  `draft-issue`, and the card and PRD templates in `draft-prd`.
- **Upstream skills moved with the work**: `build-issue` now installs `tdd` and `diagnosing-bugs`, and
  `draft-design` installs `codebase-design`. `implement-issue` declares no upstream skill of its own.
- **Three things look different**: the intake flows keep their files in a temporary folder that is
  removed when the run ends; a bug whose severity fits two levels arrives at the gate as a choice; and
  a bug given to `build-up-spec`, or a feature given to `bug-intake`, is turned away by `restate-input`.

**What you must do:** re-run `/setup-katana-skills`, which installs the atomic skills each flow now
calls and keeps one `mattpocock/skills` entry holding every path they declare. Until then, each flow
stops before its first step and names the atomic skills that are missing.
