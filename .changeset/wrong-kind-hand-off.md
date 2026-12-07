---
"katana-sdlc-skills": minor
---

`bug-intake` and `build-up-spec` now hand a wrong-kind input to each other instead of stopping, so you never retype it.

- A feature request given to `bug-intake`, or a bug given to `build-up-spec`, goes to the other flow with the run's input and run folder, and asks nothing. The hand-off is written to the decisions file as `Does this report something broken or ask for something new? -> <bug | feature> (provisional)`. If the other flow is not installed, the run stops and names the line that installs it.
- A flow hands off at most once. A flow entered by a hand-off that reaches the opposite wrong-kind stop asks that one question instead of handing back.
- Both flows reuse an output already in a run folder they are given only when the skill would run with the same inputs. `bug-intake` always runs `survey-area` again.
- `build-up-spec` now treats a duplicate the way `bug-intake` does: it comments on the item that tracks the same work, closes a tracker input as its duplicate and stops. A candidate parent epic is still a grilling question.
