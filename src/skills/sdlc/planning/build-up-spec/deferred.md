# When to settle technical design

## Check whether any decision is significant

Once requirements are settled, assess technical choices with `tech-design` against the codebase,
conventions, and accepted ADRs. Recheck after a material scope or criteria change. Ask about UX
independently per [ux-design.md](ux-design.md) — a routine technical assessment never suppresses
the UX choice — and decide issue versus epic last.

- **Routine** (follows existing patterns, settled by an accepted ADR, or local and reversible):
  skip the technical timing question, technical questions, and technical design approval (still
  resolving UX per [ux-design.md](ux-design.md)). In step 5 let `draft-spec` record the routine
  interfaces and testing seams marked `(agent-chosen; prior art: <what it follows>)`. Do not add
  `needs-tech-design`. Continue to the spec gate.
- **Significant** (new pattern/boundary, multiple defensible alternatives, hard to reverse, or
  reversing an accepted ADR): explain each significant decision briefly, then settle timing below.

## Ask only when a decision is significant

Honour an explicit timing choice in the request. Otherwise ask once before engineering questions:

> Do you want to settle the technical design now or leave it for an Engineer later?

- **Now**: after confirming the level, run `tech-design` to compare alternatives, recommend one
  option, and obtain explicit approval for the latest revision (`Approve design revision r<n>?`)
  before step 5. Do not write to the tracker, change labels, or move states during `tech-design`
  here — carry the approved design and proposed ADR rationale into `draft-spec` and publish only
  after product approval at step 8.
- **Later**: skip technical questions, keep product rollout questions, and tell `draft-spec` that
  design is deferred (`[add key interfaces]` / `[add implementation decisions]`,
  `[add testing seams]`, and `needs-tech-design` instead of `ready-for-agent`).

## After deferral

After publishing a deferred item, suggest `/tech-design <id>` for a separate design session. An
issue can instead settle design during `/implement-issue <id>` before coding; an epic needs its
technical design settled before it is sliced or built whole. Do not start either skill here.
