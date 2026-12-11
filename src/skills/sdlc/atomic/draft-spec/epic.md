# An epic

Read this when `level` is `epic`. Each section below is the step of `SKILL.md` it changes. The card is
what people scan and `wsjf` scores; the PRD is the spec agents slice and build from. Both follow the
[templates](templates.md).

## 2. Body

**The card**, written to `output`: the title on the first line, then the card's `## Goal`, `## Scope`,
`## Out of scope` and `## Success measures / DoD`, without its `Spec:` line or its WSJF block. This is
the epic file `outcome-framing` frames.

- **Goal**: who gains what.
- **Scope**: one line per capability, citing its requirements.
- **Out of scope**: starting with what the decisions turned down.
- **Success measures / DoD**: each with its baseline and target, or placeholders.

Carry a `## WSJF` block of `current` through unchanged, after the card: the caller re-scores it.

**The PRD**, written to `prd`:

- **Problem**: the problem from the user's point of view, and the behaviour today that the requirements
  change.
- **Requirements**: `R1`, `R2`, … each false today and traced to a decision or a sourced fact. A
  redrafted epic keeps the numbers of `current-prd`: a new requirement takes the next free number, and a
  dropped one stays struck through with its reason.
- **Further notes** and **Sources**: as the templates say.

## 3. Design sections

`draft-design`'s implementation decisions and testing seams go into the PRD, its new requirements as the
next free `R` numbers, and its rollout into `## Further notes`.

## 4. Labels

The plan adds `Epic` (unless `epic-label` is `no`), `needs-tech-design` when the design is deferred,
`needs-ui-design` when it holds, and the type label. `ready-for-agent` stays off an epic, since an agent
polling for it would try to build the whole epic in one run. A run that is not deferred removes a
`needs-tech-design` already there.
