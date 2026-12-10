---
"katana-sdlc-skills": patch
---

`bare-clone-workflow` no longer aborts silently in `bare-clone-init.sh` when cloning a remote without a default `HEAD`: it now prints its error message instructing you to pass the initial branch argument, and succeeds when you pass one.
