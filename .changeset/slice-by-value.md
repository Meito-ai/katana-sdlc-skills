---
"katana-sdlc-skills": minor
---

`slice-spec` now cuts an epic into the fewest slices worth releasing alone, or by architecture, instead of into tickets sized for one agent session.
- Pick `vertical, balanced` (the default), `vertical, coarse` (one slice per business capability) or `horizontal` (one ticket per repo, app or service). `fine` and the maximum number of new tickets are gone.
- A breakdown of one slice creates no ticket: it offers to build the epic whole instead.
- More than seven slices come with an explanation of why they are worth their overhead.
