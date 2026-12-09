---
"katana-sdlc-skills": patch
---

`build-up-spec`, `slice-spec`, `check-ready`, `triage-request` and `bug-intake` now label a feature that needs a UI design `needs-ui-design`, which stops the build but not the slicing, and only a person closes work as `wontfix`:

- `build-up-spec` grills a new "UI design" branch (`settled (<link>)`, `needed` or `none`) and labels the item `needs-ui-design` on `needed`. A user who decides the work will not be done ends the interview: the reason is posted as a comment, and the item is labelled `wontfix` and closed.
- `draft-slices` marks each slice `UI: yes | no`, and `slice-spec` labels a `UI: yes` ticket `needs-ui-design` while its epic is labelled so.
- `check-ready` reports `blocked: needs ui design` for an issue so labelled, and `triage-request` ends with the same line instead of routing it. An epic so labelled can still be sliced.
- `bug-intake` ends as `wontfix`, with a reason comment, when an answer to its inquiry confirms the behaviour is intended.
- `intake` and `triage-request` never close an item as `wontfix`.
- `draft-issue` and `draft-prd` plan `needs-ui-design` from the decisions file and offer it to create.
- `setup-katana-skills` writes the designer rule into the `## Katana skills` block: attach the design under `## Sources`, then remove `needs-ui-design`. Re-run it to get the rule.
