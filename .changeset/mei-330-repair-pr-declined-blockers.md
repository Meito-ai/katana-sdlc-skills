---
"katana-sdlc-skills": patch
---

`repair-pr` now reports every active blocker, its remedy and the retry command together when it declines to repair a PR, and ensures interrupted takeovers are inspected before verification:

- A declined PR's handoff keeps failed verification details and fixes, lost host-access needs and restoration steps, and the repair-cycle cap note alongside the original decline until a new commit moves the head.
- Starting a fresh run or resuming after a writer lease expires on an already taken-over commit that still owes verification prompts the flow to inspect the commit before verifying it.
- Refused checkout alignments now record their refusal status and affected paths in the decline reason instead of failing with unsupported flags.
