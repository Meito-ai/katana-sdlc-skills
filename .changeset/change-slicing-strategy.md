---
"katana-sdlc-skills": patch
---

`slice-spec` can now change the strategy of an epic that already has tickets. It keeps started and finished tickets, lists the unstarted ones it would replace, and after your approval publishes the new tickets before it closes the old ones with a link. A rerun finishes a change that stopped partway.
- When such an epic is changed to `Slicing: none`, `implement-issue` builds only the requirements its remaining tickets do not cover.
