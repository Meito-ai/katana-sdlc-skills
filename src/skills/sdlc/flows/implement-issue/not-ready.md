# When check-ready blocks

Stop and direct the user to the next step:

- `open blocker <id>`: name blocker; if user approves stacking, rerun `check-ready` with `ignore-blockers`.
- `slice first (<reason>)`: report the reason, then `/slice-spec <id>`, for an issue as for an epic.
- `needs spec`: for an otherwise specified epic awaiting technical design, suggest
  `/tech-design <epic id>`. Otherwise use `/build-up-spec <id or text>`.
- `needs reproduction`: `/bug-intake <text>`.
- `needs ui design`: waits on designer to attach design and remove `needs-ui-design` (name no flow).
- Other (`placeholder in criteria`, `needs-info`, `unconfirmed current behaviour`): name it and point to
  `/bug-intake <id>` (bug) or `/build-up-spec <id>`.

(`needs-tech-design` and design placeholders do not block here — step 5 settles them.)
