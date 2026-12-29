# An epic

Applies when grilling chooses **epic**:

- **Step 4, the last round**: once the level and any immediate design are settled, ask how to slice the epic,
  unless its card already records a `Slicing:` line or it has tickets (`/slice-spec <id>` changes those). Resolve the saved preference, any default and the toggle
  setting by [strategies.md](../slice-spec/strategies.md#resolve-the-strategy), and say where they came from.
  Then recommend one option and say why it fits this epic:
  - **Vertical**, `balanced` unless the preference says `coarse`: several outcomes are each worth releasing.
  - **Horizontal**: the value arrives only together, and the work divides along repos, apps or services.
  - **No slicing**: separate tickets would add only planning and review.
  - **Decide later**: nothing is recorded.

  Where the repo has a toggle solution, name the toggle setting each option would use, so that one answer
  settles both.
- **Step 5**: draft the epic card and PRD with `draft-spec` (respecting the adapter's `Epic label:`
  setting, and preserving existing `R` numbers when refining), passing the slicing choice. Under `none`, add
  the rollout plan when [toggles.md](../slice-spec/toggles.md) plans a toggle; `slice-spec` adds it otherwise.
- **Step 6**: run `outcome-framing` on the epic card. Hold any open framing question for step 8's
  preview (marked provisional). Assemble the card per [templates](../draft-spec/templates.md)
  (`Spec:` if separate doc + the chosen or existing `Slicing:` line + framed description + `## WSJF` when
  present; if the user rejects the rewrite at preview, keep the draft).
- **Step 8**: attach the PRD (**Epic PRD**; point `Spec:` at doc if separate) and move per
  [moves.md](moves.md). When published and not `needs-tech-design` (design is routine or approved):
  - **Vertical or horizontal**: ask **once** whether to slice it now or later. Now: hand off to `slice-spec`
    in this conversation, passing area notes and settled decisions.
  - **`none`**: name `/implement-issue <id>`, or the gate that is still open.
  - **Decide later**: stop and name both ways on: `/slice-spec <id>`, which settles the strategy with its
    breakdown, or no slicing.

  A choice made after publication approves one write:
  [record it](../slice-spec/strategies.md#record-the-choice).
