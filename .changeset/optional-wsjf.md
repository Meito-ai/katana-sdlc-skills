---
"katana-sdlc-skills": patch
---

`wsjf` is now optional across Katana's planning skills (`build-up-spec`, `bug-intake`, and `slice-spec`): teams can uncheck it on first setup or install and remove it independently via `setup-katana-skills`, which clears setup-managed `WSJF scope:` on removal while flows publish cleanly without it. When `wsjf` is installed, `/wsjf` also accepts comparable examples supplied for the current run (including completed work) to inform estimates while keeping them out of live rankings and tracker write-back.
