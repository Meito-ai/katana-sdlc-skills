---
"katana-sdlc-skills": patch
---

`implement-issue` no longer repeats a review of an unchanged change, and `open-pr` says whether it watches your PR.

- When the cut pass removes nothing, the completed reviews are reused. After a fix, a cut or a merge of the base, the affected checks and reviews run again. Changes that need a security review, or a review across repos, still always get one.
- At handoff, `open-pr` shows whether monitoring is on and until when. The default is still 30 minutes; ask for another duration or for no watch.
- With monitoring off, or when you ask only for a description, the instructions for watching are not loaded. A description-only request doesn't contact the host.
