---
"katana-sdlc-skills": patch
---

The katana skills now share one wording for their common rules, and say what to do rather than what to avoid.

- **One sentence for each shared rule:** every atomic skill states its port rule and its result rule in
  the same words. Each skill's exceptions follow in one sentence, such as `open-pr` writing its
  description when no PR can be opened.
- **Credits in frontmatter:** the "adapted from" and licence paragraphs moved out of the skill bodies,
  into frontmatter `metadata` and the `LICENSE-*` files beside each skill. Agents no longer read them
  on every run.
- **Fewer prohibitions:** most "never" rules now say what the skill does instead. A "never" is kept
  only for a hard guardrail, such as `review-change` reviewing only in fresh contexts or `open-pr`
  leaving the merge to reviewers.
- **Shorter descriptions** for `bug-intake`, `build-up-spec`, `setup-katana-skills` and
  `paas-pulumi-infra-setup`, now at most 35 words each.

Nothing to do: your next `apm install` picks them up.
