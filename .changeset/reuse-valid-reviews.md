---
"katana-sdlc-skills": patch
---

`implement-issue` no longer repeats a review when nothing changed since it ran, for example when the cut pass finds nothing to cut. After a fix, a cut or a merge of the base, it repeats the affected checks and reviews, and `open-pr` does the same before it pushes.
