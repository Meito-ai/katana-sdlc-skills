---
name: draft-design
description: "Draft the design of an issue or an epic in deep-module vocabulary: the key interfaces (an epic's implementation decisions), the testing seams, any rollout steps, the new acceptance criteria in EARS and the ADRs to propose, with each open choice listed with its options and a recommendation; a checked formal model when one is wanted. Use when an issue's or an epic's design is not settled, or as the design step of an unattended run."
metadata:
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/codebase-design"
---

# Draft design

Draft the **design** an issue or an epic is built from, as one file whoever calls the skill can put
behind a gate: what changes at which interface, where the tests attach, what has to happen once on
rollout, which criteria the design adds, which decisions need an ADR, and what is still open. The skill
reads the code and writes the draft. It never writes the issue, never commits, and never asks anyone
anything: each open choice goes into the draft with its options and a recommendation.

## Requirements

- **`codebase-design`** from `mattpocock/skills` >= v1.3.2, whose vocabulary the draft is written in
  (modules, interfaces, depth, seams). This skill's `apm.yml` declares it, but a repo that already pins
  `mattpocock/skills` keeps its own pin and subset, silently: when it is not deployed, end
  `blocked: missing codebase-design`.
- **`formal-model`**, the atomic katana skill it runs for a formal model. When it is needed and not
  deployed, end `blocked: missing formal-model`.

## Inputs

- **`item`** (required): the path of what is being designed: an issue, an epic's PRD, a slice of an
  epic, a bug's reproduction report, or the decisions file an item is being drafted from.
- **`level`** (optional): `issue` or `epic`; `issue` by default. An epic's draft names
  implementation decisions and requirements where an issue's names key interfaces and criteria.
- **`prd`** (optional): the path of the parent epic's PRD, or the epic's own when `item` is not it.
- **`area-notes`** (optional): the path of the area notes `survey-area` wrote: where reading the code
  starts.
- **`adrs`** (optional): the paths of the accepted ADRs, and those proposed on the branch.
- **`formal-model`** (optional): `yes` or `no`: whether to generate a formal model. Settles the one
  question this skill can return.
- **`tool`** (optional): the value of the `Formal model:` line, passed on to `formal-model`.

A missing or unreadable required input ends the run as `blocked: missing <input>`. The skill never
infers one.

## Outputs

- **`output`** (required): the path the [design draft](#design-draft) is written to.
- **`model`** (optional): a directory for the draft `formal-model` checks (`design.md`), its report
  (`report.md`) and the model's files. Required when `formal-model` is `yes`.

The skill writes its ports only when it ends `done`, and overwrites a file already at a port's path.
After any other result, every port's path is as the caller left it: anything written into `model`
during the run is removed. It writes no other file.

## Results

The skill ends with exactly one result, as the last lines of its reply.

- `done`: `done: <output>`, the design draft, open choices included.
- `decision needed`: when the design involves concurrency, distributed state, a protocol or a state
  machine whose invariants tests can't cover well, and no `formal-model` input was passed. This is the
  only `decision needed` this skill returns, and it comes before anything is drafted. Nothing is
  written. The reply names the trigger in the code's words and what a model would check:

  ```
  decision needed: Generate a formal model of this design? <the trigger, and what a model would check>
  Options: yes | no
  Recommendation: <option> - <why>
  ```

  The caller runs the skill again with `formal-model` set to the answer. The skill never asks which
  tool: that is the `tool` input, and TLA+ without one.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable, or no `output` was passed.
  - `missing model`: `formal-model` is `yes` and no `model` was passed.
  - `missing codebase-design` or `missing formal-model`: a skill it needs is not deployed.
  - `output overwrites <input>`: a port is the path of one of the inputs.
  - `formal-model: <reason>`: `formal-model` ended `blocked`.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails: a missing required input or `output`; a port
that is one of the inputs; `formal-model: yes` without `model`; `codebase-design` not deployed.

### 2. Read

Read `item`, `prd` and the ADRs, then the code down to each place the item's behaviour lives, starting
from the area notes. Note the seams that exist today and the tests at them: they are the prior art.

### 3. Formal model question

Decide whether the design involves concurrency, distributed state, a protocol or a state machine whose
invariants tests can't cover well. When it does and `formal-model` was not passed, end with the
`decision needed` above. With `formal-model: no`, or with no trigger, draft no model.

### 4. Draft

In `codebase-design`'s vocabulary, draft each part of the [design draft](#design-draft):

- **Key interfaces**: the delta to types, signatures and config, by interface rather than by file.
- **Testing seams**: each with the criteria verified there. Prefer an existing seam, take the highest
  that reaches the behaviour, use as few as possible, and note prior art.
- **Rollout**: one-off steps a deploy or a consumer needs. A repeatable procedure is a knowledge-base
  doc instead, and goes under open choices.
- **New criteria** the design uncovers, under `draft-issue`'s [EARS rules](../draft-issue/ears.md), as
  the item's next `AC` numbers. With a PRD, each also takes the PRD's next free `R` number, cited
  (`AC4 (R7)`); nothing is renumbered or deleted. An epic's new requirements are `R` numbers only.
- **Proposed ADRs**: one for each decision of significant impact: a new answer to a problem the repo has
  no accepted answer to (a new pattern, library or module boundary, or a reversal of an accepted ADR),
  or an accepted answer no ADR records yet. Use the repo's ADR format when the ADRs passed show one.
- **Open choices**: each decision the inputs do not settle, with its options and a recommendation.

### 5. Formal model

Only with `formal-model: yes`. Write the draft to `<model>/design.md`, and run `formal-model` with `item`
set to it, `area-notes`, `tool` when passed, `output` at `<model>/report.md` and `model` at `<model>`.
Its result routes the run:

- `done` with a passing check: its criteria join the draft's new criteria.
- `done` with a counterexample: revise the draft so that the sequence can no longer happen, rewrite
  `<model>/design.md`, and run `formal-model` again on the revision. A counterexample left after one
  revision goes into the draft as an open choice, with the revision tried, so the gate never closes on a
  model that fails unseen.
- `blocked: <reason>`: end the run `blocked: formal-model: <reason>`.

### 6. Write

Write the draft to `output`. Then `done: <output>`.

## Design draft

```markdown
## Key interfaces
- `<TypeName>`: <what changes, and why>

## Testing seams
- <seam>: AC1, AC3; prior art: <a similar test>

## Rollout
- <one-off step> | none

## New criteria
- [ ] AC4 (R7). When <trigger>, the <system> shall <response>.

## Proposed ADRs
- <title>: <the decision, its context and the options weighed> | none

## Open choices
- <choice>: <option A> | <option B>. Recommendation: <option> - <why> | none

## Formal model
<the invariants, the check's result and scope, and the criteria they add, from `<model>/report.md`> | none
```

For an epic, `## Key interfaces` is an epic's `## Implementation decisions`: the modules built or
changed, their interfaces, schema changes, API contracts and architectural decisions. The open choices
travel in the draft to the caller's gate, each with its options and a recommendation.
