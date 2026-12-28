---
"katana-sdlc-skills": patch
---

Teams can now have an approved epic built whole, and a large ticket no longer has to be split first.

- `build-up-spec` asks after publishing an epic whether to slice it now, build it whole or decide later. Building it whole records `Slicing: none` on the card and adds `ready-for-agent` once nothing is waiting. If your automation picks up everything labelled `ready-for-agent`, it now also picks up these epics.
- `check-ready` and `intake` report such an epic ready whatever its size, and never send a ticket to slicing for its size. An epic without the line is routed as before.
- `implement-issue` delivers the epic without child tickets, as one PR per changed repo with commits named by requirement.
