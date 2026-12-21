---
"katana-sdlc-skills": patch
---

`open-pr` now stays active for the full watch window (30 minutes by default, honouring user-specified durations and opt-outs) instead of ending early when CI passes:

- Polls every 60–120 seconds for current head, CI checks, human and bot review submissions (including `COMMENTED` reviews and same-account feedback), inline threads, and conversation comments, then verifies and repairs confirmed in-scope defects on the same branch without another prompt.
- Replies directly in each original inline thread with the fix commit SHA and verification (or code evidence when no change is needed, or the decision needed when disputed), resolves settled threads after the reply is visible on GitHub and GitLab, leaves disputed or human-decision threads open, and verifies the PR is still open on the expected commit while rereading live thread state so retries complete only unfinished work.
- Runs a fresh check at the watch deadline and reports watch times, stop reason, current head and checks, addressed findings, linked open or blocked threads, and the resume command when stopping early.
