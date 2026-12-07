---
"katana-sdlc-skills": minor
---

`build-up-spec` now treats a duplicate the way `bug-intake` does, and both flows take a run folder from a caller.

- When the tracker search finds an item that tracks the same work, `build-up-spec` comments on it, closes a tracker input as its duplicate and stops, asking nothing. A candidate parent epic is still a grilling question with a recommendation, and so is an item that only overlaps.
- Both flows reuse an output already in a run folder they are given only when the skill would run with the same inputs. `bug-intake` always runs `survey-area` again, because `expected` is a new input to it.
- A feature request given to `bug-intake`, or a bug given to `build-up-spec`, still stops and points to the other flow.
