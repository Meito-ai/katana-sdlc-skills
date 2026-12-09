---
"katana-sdlc-skills": patch
---

A feature that needs a UI design is labelled `needs-ui-design`, which stops the build but not the slicing, and only a person closes work as `wontfix`:

- `build-up-spec` grills a new "UI design" branch (`settled (<link>)`, `needed` or `none`) and labels the item `needs-ui-design` on `needed`. A user who decides the work will not be done ends the interview: the reason is posted as a comment, and the item is labelled `wontfix` and closed.
- `draft-slices` marks each slice `UI: yes | no`, and `slice-spec` labels a `UI: yes` ticket `needs-ui-design` while its epic is labelled so.
- `check-ready` reports `blocked: needs ui design` for an issue so labelled, and `triage-request` ends with the same line instead of routing it. An epic so labelled can still be sliced.
- `bug-intake` ends as `wontfix`, with a reason comment, when an answer to its inquiry confirms the behaviour is intended.
- `intake` and `triage-request` never close an item as `wontfix`.
- `draft-issue` and `draft-prd` offer `needs-ui-design` and `wontfix` to create, and their `labels.mjs plan` takes `--ui-design yes|no`.
- `setup-katana-skills` writes the designer rule into the `## Katana skills` block: attach the design under `## Sources`, then remove `needs-ui-design`. Re-run it to get the rule.
