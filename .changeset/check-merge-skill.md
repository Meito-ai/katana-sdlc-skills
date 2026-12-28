---
"katana-sdlc-skills": patch
---

`check-merge` is a new skill that moves an issue to a state such as QA once every required PR has merged into its intended branch. Add `merged=<state>` to `States:` to turn it on, or `merged=none` to leave the move to people. Without a `merged` entry nothing changes. If a merge happens after `open-pr` stops watching, run `/check-merge <id>`. Existing installs need `check-merge` added, which `/setup-katana-skills` does.
