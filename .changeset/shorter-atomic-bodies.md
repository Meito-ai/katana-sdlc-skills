---
"katana-sdlc-skills": patch
---

`review-change`, `wsjf`, `outcome-framing`, `draft-issue`, `verify-change`, `draft-design` and
`paas-pulumi-infra-setup` are shorter: every `SKILL.md` is now at most 1,500 words, so agents read less on
every run. Their inputs, outputs and results are unchanged, and so is what they do, apart from the one
change to `review-change` below.

- What only some runs need moved into files beside each `SKILL.md`, read only when that case comes up:
  `review-change`'s re-review rules, `wsjf`'s cold start, `outcome-framing`'s rules for each epic type,
  `draft-issue`'s bug rules, `verify-change`'s mutation and evidence steps, `draft-design`'s formal-model
  step, and `paas-pulumi-infra-setup`'s live catalog, CI workflow and stack creation.
- `review-change`'s reviewers now read their own axis's brief from `reviewers.md`, beside its `SKILL.md`,
  rather than having it pasted into their prompt.
- `wsjf`'s guidance for callers on showing a result and writing a block back is now in `callers.md`.
