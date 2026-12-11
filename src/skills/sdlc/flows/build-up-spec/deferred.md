# A design-deferred run

Applies when the user defers design (modules, interfaces, contracts, seams) to an engineer or identifies as
product owner.

- **Deciding (step 1)**: deferred if explicitly stated; if product owner didn't say, queue in grilling round
  1 (_shape design now, or defer to engineer?_, holding Interfaces until answered); otherwise not deferred
  (including `needs-tech-design` items, where the engineer refines unless deferred again).
- **Effects**: step 4 skips Interfaces and formal-model; step 5 passes `deferred=yes` and omits `design`
  (writes design placeholders only); step 8 labels `needs-tech-design` instead of `ready-for-agent` and
  ends with `/build-up-spec <item id>`.
