---
"katana-sdlc-skills": minor
---

`build-up-spec` now recommends vertical slicing, horizontal slicing or no slicing in the last interview round, and records your choice on the epic, for example `Slicing: vertical, balanced`. It makes an item one ticket when it has a single valuable outcome, whatever its size, and an epic when it has more.
- `check-ready` no longer reports a small epic without that line as ready. It names the missing strategy, and `intake` routes the epic to `slice-spec`. To build an existing epic whole, add `Slicing: none` to its card.
