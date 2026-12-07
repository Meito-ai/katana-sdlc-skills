---
"katana-sdlc-skills": minor
---

`bug-intake` now stops for a person only when the bug is unclear, and it now writes to the tracker without asking.

- A clear bug is published with `ready-for-agent` and no question. The restatement strike, the draft confirm and the preview are gone, and so is the duplicate menu. After it drafts and scores, the flow runs `check-ready` on the draft. On `Spec review: not required` it publishes.
- On `Spec review: required`, `blocked: placeholder in criteria` or `blocked: unconfirmed current behaviour`, it opens a **spec gate** (`spec-gate.md`): `grilling` with one question per reason, a redraft, then a preview. The gate's first round shows the restatement's lines with their sources. With no `Backlog:` line it asks for the target, and it offers to create a missing label.
- A question a skill returns, such as a severity, is answered with its recommendation, written to the decisions file as `(provisional)`. A provisional answer makes `check-ready` require the spec gate.
- `insufficient detail` publishes with `needs-info` and the triage notes. A `failed` reproduction opens the gate, which offers asking the reporter or stopping.
- A Critical bug is reported first, with "fix now".
- A duplicate gets a comment on the original. A tracker report is also closed as its duplicate, and the run stops with both links. To refine the original, run `bug-intake` on its id.

What to do: install `check-ready` (`setup-katana-skills` picks it with `bug-intake`). `bug-intake` now declares `grilling` from `mattpocock/skills` in its own `apm.yml`, so a repo that pins `mattpocock/skills` at an older ref than v1.3.2 must raise it.
