---
"katana-sdlc-skills": patch
---

`triage-request` is a new skill that decides what an incoming request is and where it goes next. It takes free text, an automated error or bug report, or a backlog item, and writes one route: `answer`, `bug`, `feature`, `slice`, `ready` or `duplicate`, with `Goal:`, `Next:` and `Kind:` lines that an orchestrator can route on.

- It is an atomic skill in the factory set: run it after `survey-area` and `check-ready`, passing `input` and `origin` (`text`, `report` or `tracker`), and optionally `candidates`, `readiness`, `area-notes` and `decisions`.
- A goal or kind it cannot settle ends `decision needed` with a fixed question; add the answer to `decisions` and run it again. It ends `blocked` on a malformed `origin` or `decisions` file, a closed item, an epic with no open child, or an open blocker.
- `setup-katana-skills` offers it. Nothing else changes: no existing skill calls it yet.
