---
name: draft-design
description: "Draft interfaces, coupling, artifact lifecycle, alternatives, testing seams, rollout, criteria, proposed ADRs and optional formal models for an issue or epic when technical design is requested."
metadata:
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/codebase-design"
---

# Draft design

Draft the requested technical design. Preserve valid approved choices; focus on the remaining
gaps. Always produce a draft on success, even when only documenting
an existing interface or regression seam.

## Requirements

- **`codebase-design`** from `mattpocock/skills` >= v1.3.2, whose vocabulary (modules, interfaces, depth,
  seams) and `DESIGN-IT-TWICE.md` pattern the draft uses. This skill's `apm.yml` declares it, but a repo
  pinning `mattpocock/skills` keeps its own pin and subset silently: when needed for drafting but absent,
  end `blocked: missing codebase-design`.

## Inputs

- **`item`** (required): inline text or file path of what is being designed: an issue, an
  epic's PRD, a slice of an epic, a bug's reproduction report, or proposed scope, criteria and decisions before publication.
- **`gaps`** (optional): inline text or file path with open technical decisions and evidence from the caller.
- **`level`** (optional): `issue` or `epic`; `issue` by default. An epic's draft names implementation
  decisions and requirements where an issue's names key interfaces and criteria.
- **`prd`** (optional): inline text or file path of the parent epic's PRD, or the epic's own when `item`
  is not it.
- **`area-notes`** (optional): inline text or file path of the area notes `survey-area` wrote: where
  reading the code starts.
- **`adrs`** (optional): paths of the accepted ADRs, and those proposed on the branch.
- **`workspace`** (optional): bindings from `resolve-workspace`, or caller-written in its format; see
  [coupling.md](coupling.md#7-across-repositories).
- **`decisions`** (optional): inline text or file path with one `<question> -> <answer> (<who answered>)`
  line per settled answer (last line for a question holds; `(provisional)` holds until a person answers;
  normalized published Markdown: unwrap one code fence, unescape `\` before punctuation). Any other
  non-blank line ends `blocked: decisions is malformed`. The one question this skill returns,
  `Generate a formal model of this design?`, is settled by `yes` or `no`: the **model answer**.
- **`tool`** (optional): the value of the `Formal model:` line; TLA+ when absent.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

Returns the [design draft](#design-draft) inline by default.

- **`output`** (optional): path to write the design draft instead of returning inline.
- **`model`** (optional): directory for the formal model specification, checker configuration/output, and
  `report.md`. Required when the model answer is `yes`.

Writes `output` and `model` only on `done`, overwriting any file at `output` and no other file outside
`model`. A run that ends otherwise removes whatever it wrote into `model`.

## Results

Ends with exactly one result on the last line of its reply.

- `done`: return the draft inline and end `done`, or write it to `output` and end `done: <output>`.
- `decision needed`: only when a model is necessary (step 3) and `decisions` holds no model answer.
  Comes before drafting; nothing is written.

  ```
  Options: yes | no
  Recommendation: <option> - <why>
  decision needed: Generate a formal model of this design? <the invariant, its enforcing mechanism, and what tests leave uncertain>
  ```

  The caller adds the answer to `decisions` and runs the skill again. The modelling tool is `tool`, else
  TLA+.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable.
  - `missing model`: the model answer is `yes` and no `model` directory was passed.
  - `output overwrites <input>`: `output` or `model` matches an input file path.
  - `missing codebase-design`: drafting needs `codebase-design` and it is missing.
  - `decisions is malformed`: a non-blank line of `decisions` does not match the answer format.
  - `no checker for <tool>`: the modelling tool's checker is not installed (names the install command).

## Steps

### 1. Preconditions

Check in order, ending at the first failure: missing required input; `output` or `model` matching an
input path; malformed `decisions`; model answer of `yes` without `model`.
Confirm `codebase-design` is deployed (`blocked: missing codebase-design` if absent).

### 2. Ground the draft

Read every input, then locate the affected interfaces and tests in the code to constrain the proposal.
Flag conflicts and new decisions under open choices instead of silently changing accepted
requirements. Name the callers per [callers.md](callers.md).

### 3. Formal model question

A model is necessary only for concurrency, distributed state, a protocol or a state machine where the
draft names the invariant, the mechanism that would enforce it, and what ordinary tests and evals leave
uncertain. When the risk is whether an agent follows instructions, prefer simulated workflows and
evals: no model. When necessary and `decisions` holds no model answer, end with the `decision needed`
block above; otherwise skip step 5.

### 4. Draft

#### Parallel alternatives (at most one fan-out per run)

Only when `gaps` holds a significant decision with two or more defensible options not already settled in
`decisions`: run one fan-out for the primary decision using `codebase-design`'s `DESIGN-IT-TWICE.md`
pattern. Otherwise draft a single design with no fan-out and omit `## Alternatives`.

1. Launch **three fresh sub-agents in parallel** with a grounded brief (constraints, `codebase-design`
   vocabulary, domain glossary), each under a distinct constraint:
   - **Smallest interface**: minimize entry points and maximize leverage.
   - **Most flexible**: support extension and varied use cases.
   - **Simplest for the common caller**: make the default case trivial.
2. When the design adds or changes an integration across a module boundary (the coupling lens applies),
   launch a **fourth fresh sub-agent in parallel**:
   - **Weakest integration strength across boundaries**: contract-level seams / ports and adapters per
     [coupling.md](coupling.md).
3. **No sub-agents available**: draft the same alternatives sequentially in your own context.
4. Synthesize them in `## Alternatives`: each alternative's interface sketch and trade-offs, a comparison
   covering **depth**, **locality**, **seam placement** and **coupling**, and a recommendation.
5. Build the rest of the draft from the recommended alternative (or a clear hybrid) and list the choice
   in `## Open choices` for the caller's gate. `## Alternatives` is shown at the gate and not saved; on a
   rerun with the choice settled in `decisions`, emit the chosen design without `## Alternatives`.

#### Draft sections

In `codebase-design`'s vocabulary, draft each part of the [design draft](#design-draft):

- **Key interfaces**: delta to types, signatures and config, by interface rather than by file.
- **Coupling**: when the design adds or changes an integration across a module boundary, apply
  [coupling.md](coupling.md) (including its critical-imbalance rule before emitting); otherwise write
  `none`.
- **Artifact lifecycle**: when the design adds or changes a durable artifact, apply
  [lifecycle.md](lifecycle.md) (one nine-row table per artifact named above its table, writing
  unanswerable rows as `open: <the question>` and mirroring them under `## Open choices` with
  options and a recommendation); otherwise write `none`.
- **Testing seams**: each with the criteria verified there. Prefer an existing seam, take the highest
  that reaches the behaviour, use as few as possible, and note prior art.
- **Rollout**: one-off steps a deploy or consumer needs. A repeatable procedure is a knowledge-base doc
  instead, and goes under open choices.
- **New criteria** uncovered by the design, under `draft-spec`'s [EARS rules](../draft-spec/ears.md), as
  the item's next `AC` numbers. With a PRD, each also takes the PRD's next free `R` number, cited
  (`AC4 (R7)`); keep existing numbers intact. An epic's new requirements are `R` numbers only.
- **Proposed ADRs**: one for each decision of significant impact (new pattern, library or module boundary,
  reversal of an accepted ADR, or accepted answer no ADR records yet), listing rejected alternatives from
  any fan-out as alternatives considered. Follow the repo's ADR format when passed ADRs show one.
- **Open choices**: each decision the inputs do not settle (including any unresolved critical coupling
  imbalance or `open:` lifecycle row), with options and a recommendation.

### 5. Formal model

Only with a model answer of `yes`: follow [model.md](model.md).

### 6. Emit

Return the draft inline and end `done`, or write it to `output` and end `done: <output>`.

## Design draft

```markdown
## Callers
- <caller>: supplies <...>; resumes <...>; owns <timing, persistence, retries, approval>. Split: <placement and why>

## Key interfaces
- `<TypeName>`: <what changes, and why>

## Coupling
none
(or, when an integration crosses a module boundary:
Abstraction level: <level>
- <A> → <B>: shares <knowledge>; <strength>, <distance>, <volatility>; balanced | <action>)

## Artifact lifecycle
<one nine-row table per durable artifact per lifecycle.md (`open: <question>` for unknowns), or `none`>

## Alternatives
<when fan-out ran: each alternative's interface sketch and trade-offs, comparison on depth, locality, seam placement and coupling, and recommendation; omit when no fan-out ran>

## Testing seams
- <seam>: AC1, AC3; prior art: <a similar test>

## Rollout
- <one-off step> | none

## New criteria
- [ ] AC4 (R7). When <trigger>, the <system> shall <response>.

## Proposed ADRs
- <title>: <the decision, its context and the alternatives considered> | none

## Open choices
- <choice>: <option A> | <option B>. Recommendation: <option> - <why> | none
(keep options pipe-separated with `|` and one recommendation per open choice)

## Formal model
<the invariants, the check's result and scope, and the criteria they add, from `<model>/report.md`> | none
```

For an epic, `## Key interfaces` is `## Implementation decisions`: the modules built or changed, their
interfaces, schema changes, API contracts and architectural decisions. Open choices travel in the draft
to the caller's gate, each with options and a recommendation.
