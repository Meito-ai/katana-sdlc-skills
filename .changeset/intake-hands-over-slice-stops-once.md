---
"katana-sdlc-skills": patch
---

`intake` hands over cleanly, and `slice-spec` asks once.

- `bug-intake`, `build-up-spec` and `slice-spec` take `intake`'s run folder and its area notes, and run no `survey-area` of their own. Run standalone, they survey as before. `slice-spec` also takes the epic's id from `intake`.
- `bug-intake` and `build-up-spec` pass `restate-input` the kind from `triage-request`'s `Kind:` line. When `restate-input` reports the other kind and nobody settled the kind (no answer, or a `(provisional)` one), the flow records the corrected kind and hands the request to the other flow, once. When a person settled it, the run ends `blocked: kind disagrees`.
- `slice-spec` stops once, at the breakdown. After you approve it, it drafts, scores and publishes without a ticket preview or a WSJF edit round. A ticket whose draft keeps a placeholder or an open design choice is published `needs-info`, and the final report lists those tickets, the grounding corrections and the WSJF ranking. A missing label is created without asking.
- `build-up-spec` no longer asks "slice it now?": a published epic not labelled `needs-tech-design` goes straight to `slice-spec`.
