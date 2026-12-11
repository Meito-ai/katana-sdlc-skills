---
"katana-sdlc-skills": minor
---

`reproduce-bug`, `setup-katana-skills` and `issue-tracker` drop unused fields:

- `reproduce-bug` removes the unused `reporter` input and its `<reporter's handle>` placeholder in triage notes. Drop `reporter` from any orchestrator binding that passed it.
- `setup-katana-skills` and `issue-tracker` remove the unused `Triage owner:` prompt and configuration line. Any existing `Triage owner:` line in your `## Katana skills` block is ignored and can be removed on your next `/setup-katana-skills` run.
