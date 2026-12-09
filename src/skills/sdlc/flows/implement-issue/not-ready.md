# When check-ready blocks

Read this when `check-ready` ends `blocked`. Each result stops the run, naming what to run next:

- `blocked: open blocker <id>`: name the blocker. The user may override it, to stack on its branch for
  example: run `check-ready` again with it in `ignore-blockers`.
- `blocked: slice first`: name `/slice-spec <epic id>`.
- `blocked: needs spec`: name `/build-up-spec <id or text>`.
- `blocked: needs reproduction`: name `/bug-intake <text>`.
- `blocked: needs ui design`: the item waits for a designer, who attaches the design and removes
  `needs-ui-design`; run it again then. Name no flow.
- Any other `blocked` (a placeholder in the criteria, `needs-info`, an unconfirmed current behaviour):
  name it. Completing it is intake's work: name `/bug-intake <id>` for a bug, `/build-up-spec <id>`
  otherwise.

Design placeholders and `needs-tech-design` never block here: they are step 6's work.
