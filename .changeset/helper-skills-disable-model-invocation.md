---
"katana-sdlc-skills": patch
---

Internal flow/orchestrator helper skills (`address-findings`, `build-issue`, `check-ready`, `draft-design`, `draft-issue`, `draft-prd`, `draft-slices`, `formal-model`, `open-pr`, `record-adrs`, `reproduce-bug`, `restate-input`, `survey-area`, `triage-design`, `triage-request`, `update-docs`) now set `disable-model-invocation: true` so they do not consume always-on context load; standalone skills (`review-change`, `verify-change`, `visual-pr`, `wsjf`, `outcome-framing`, `issue-tracker`, `bare-clone-workflow`, `branch-shutdown`) remain model-invoked.
