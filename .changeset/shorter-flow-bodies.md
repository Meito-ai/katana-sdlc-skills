---
"katana-sdlc-skills": patch
---

`implement-issue`, `build-up-spec`, `bug-intake`, `slice-spec`, `branch-shutdown` and
`setup-katana-skills` are shorter: each `SKILL.md` is now at most 1,500 words, so agents read less on
every run. What they do is unchanged.

- The four flows that call atomic skills state once how a step binds its ports, by name in the run
  folder, and once that a `blocked` result stops the run. Their steps state only what differs.
- What only some runs reach (an epic, a trivial change, resuming, a plain clone, the wiring for one
  picked skill) moved into files beside each `SKILL.md`, read only when that case comes up.
- The run folder's files are renamed after the skill that writes them: `<run>/verify-change.md` in place
  of `<run>/verification.md`, `<run>/review-change-<n>.md` in place of `<run>/review-<n>.md`, and so on.
  A branch that `implement-issue` left mid-run under the old names should finish on the old version, or
  remove its `<git-dir>/katana/<branch>/` folder and restart.

Otherwise nothing to do: your next `apm install` picks them up.
