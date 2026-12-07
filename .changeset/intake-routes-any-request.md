---
"katana-sdlc-skills": patch
---

New `intake` flow: `/intake` takes any request (free text, an error report or a tracker item) and runs the flow that fits it, so nobody has to pick one.

- It searches the tracker for the same work, then runs `survey-area`, `check-ready` and `triage-request`, and hands off without asking: `bug-intake`, `build-up-spec`, `slice-spec` or `implement-issue`. `bug-intake` and `build-up-spec` take its run folder, so they reuse what the same inputs would give.
- A question it can answer from the repo it answers itself, read-only and with citations, ending `Change needed: yes` or `no`. On `yes` it triages again as a change.
- A duplicate gets a comment on the original, and a tracker request is closed as its duplicate. That is its only tracker write.
- A question a skill returns is answered with its recommendation, marked `(provisional)`, and the next flow's gate shows it to a person.
- Picking `intake` in `/setup-katana-skills` also picks `survey-area`, `check-ready`, `triage-request` and the four flows it hands off to; rerun setup to add the `/intake` line to your agents block.
