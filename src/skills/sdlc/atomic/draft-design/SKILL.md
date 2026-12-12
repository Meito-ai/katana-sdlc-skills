---
name: draft-design
description: "Triage whether an issue's or epic's design is settled, and draft key interfaces, testing seams, EARS criteria, proposed ADRs and optional formal models when not. Use when design may be unsettled."
metadata:
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/codebase-design"
---

# Draft design

Check whether a change needs technical design. Return the evidence when existing interfaces and
tests suffice. Otherwise identify what is open and, in draft mode, propose a design.

## Requirements

- **`codebase-design`** from `mattpocock/skills` >= v1.3.2, whose vocabulary the draft uses (modules,
  interfaces, depth, seams). This skill's `apm.yml` declares it, but a repo pinning `mattpocock/skills`
  keeps its own pin and subset silently: when needed for drafting but absent, end `blocked: missing codebase-design`.

## Inputs

- **`item`** (required): inline text or file path of what is being evaluated or designed: an issue, an
  epic's PRD, a slice of an epic, a bug's reproduction report, or proposed scope, criteria and decisions before publication.
- **`mode`** (optional): `draft` (default) or `triage` for the verdict alone.
- **`level`** (optional): `issue` or `epic`; `issue` by default. An epic's draft names implementation
  decisions and requirements where an issue's names key interfaces and criteria.
- **`prd`** (optional): inline text or file path of the parent epic's PRD, or the epic's own when `item`
  is not it.
- **`area-notes`** (optional): inline text or file path of the area notes `survey-area` wrote: where
  reading the code starts.
- **`adrs`** (optional): paths of the accepted ADRs, and those proposed on the branch.
- **`label-map`** (optional): `<katana name>=<label>,…`, when the repo names `needs-tech-design`
  otherwise.
- **`decisions`** (optional): inline text or file path with one `<question> -> <answer> (<who answered>)`
  line per settled answer (last line for a question holds; `(provisional)` holds until a person answers;
  normalized published Markdown: unwrap one code fence, unescape `\` before punctuation). Any other
  non-blank line ends `blocked: decisions is malformed`. The one question this skill returns,
  `Generate a formal model of this design?`, is settled by `yes` or `no`: the **model answer**.
- **`tool`** (optional): the value of the `Formal model:` line; TLA+ when absent.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

Returns the verdict and rationale inline by default. Only draft mode can include a [design draft](#design-draft).

- **`output`** (optional): path to write the verdict or design draft instead of returning inline.
- **`model`** (optional): directory for the formal model specification, checker configuration/output, and
  `report.md`. Required only in draft mode with a `yes` model answer. Unused in triage.

Writes `output` and `model` only on `done`, overwriting any file at `output` and no other file outside
`model`. A run that ends otherwise removes whatever it wrote into `model`.

## Results

Ends with exactly one result on the last line of its reply.

- `done`: returns the verdict or draft inline and ends `done`, or writes it to `output` and ends
  `done: <output>`.
  - First line `Design: settled` or `Design: needed`, then the rationale.
  - Only `needed` in draft mode adds the design draft with open choices.
- `decision needed`: in draft mode when design is needed, involves concurrency, distributed state, a protocol or a
  state machine whose invariants tests can't cover well, and `decisions` holds no model answer. Comes
  before drafting; nothing is written.

  ```
  Options: yes | no
  Recommendation: <option> - <why>
  decision needed: Generate a formal model of this design? <the trigger, and what a model would check>
  ```

  The caller adds the answer to `decisions` and runs the skill again. The modelling tool is `tool`, else
  TLA+.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable.
  - `invalid mode`: expected `draft` or `triage`.
  - `missing model`: in draft mode the model answer is `yes` and no `model` directory was passed.
  - `output overwrites <input>`: `output` or `model` matches an input file path.
  - `missing codebase-design`: drafting needs `codebase-design` and it is missing.
  - `decisions is malformed`: a non-blank line of `decisions` does not match the answer format.
  - `no checker for <tool>`: the modelling tool's checker is not installed (names the install command).

## Steps

### 1. Preconditions

Check in order, ending at the first failure: missing required input; `output` or `model` matching an
input path; malformed `decisions`; invalid mode; in draft mode only, model answer of `yes` without `model`.

### 2. Read and triage

Read `item`, `prd`, `adrs`, `area-notes` and `decisions`. Trace each requested behaviour to its
interface and testing seam in current code. Apply the same test before publication and at pickup.

**Design: settled** requires all of the following:

1. No explicit design placeholder (including escaped `[add key interfaces]`, `[add testing seams]`
   or `[add implementation decisions]`) or mapped `needs-tech-design` label remains.
2. Existing or approved interfaces and seams cover every criterion or proposed behaviour.
   For raw scope or decisions, infer coverage from code and tests even without design sections.
   Cite the concrete seam for each behaviour.
   Missing evidence, a new undefined interface or an uncovered criterion requires design.
3. No significant choice remains open. Recheck patterns, libraries, module boundaries and ADRs.
   An approved proposal awaiting its ADR commit stands unless evidence changed or conflicts.

If settled, explain why no new design is needed or which approved design still fits.
Otherwise return **Design: needed** and name the specific gaps, retaining valid choices.
Neither item size nor an answer about timing decides this verdict.

If settled or in `triage` mode, emit only the verdict and rationale, then end `done` (or
`done: <output>`). Skip drafting, model questions and checker runs. Otherwise confirm
`codebase-design` is deployed (`blocked: missing codebase-design` if absent) and continue.

### 3. Formal model question

Decide whether the design involves concurrency, distributed state, a protocol or a state machine whose
invariants tests can't cover well. When it does and `decisions` holds no model answer, end with the
`decision needed` block above. With a model answer of `no` or no trigger, skip step 5.

### 4. Draft

In `codebase-design`'s vocabulary, draft each part of the [design draft](#design-draft):

- **Key interfaces**: delta to types, signatures and config, by interface rather than by file.
- **Testing seams**: each with the criteria verified there. Prefer an existing seam, take the highest
  that reaches the behaviour, use as few as possible, and note prior art.
- **Rollout**: one-off steps a deploy or consumer needs. A repeatable procedure is a knowledge-base doc
  instead, and goes under open choices.
- **New criteria** uncovered by the design, under `draft-spec`'s [EARS rules](../draft-spec/ears.md), as
  the item's next `AC` numbers. With a PRD, each also takes the PRD's next free `R` number, cited
  (`AC4 (R7)`); keep existing numbers intact. An epic's new requirements are `R` numbers only.
- **Proposed ADRs**: one for each decision of significant impact (new pattern, library or module boundary,
  reversal of an accepted ADR, or accepted answer no ADR records yet). Follow the repo's ADR format when
  passed ADRs show one.
- **Open choices**: each decision the inputs do not settle, with options and a recommendation.

### 5. Formal model

Only with a model answer of `yes`: follow [model.md](model.md).

### 6. Emit

Return the draft inline and end `done`, or write it to `output` and end `done: <output>`.

## Design draft

```markdown
Design: needed
<what was open>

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

For an epic, `## Key interfaces` is `## Implementation decisions`: the modules built or changed, their
interfaces, schema changes, API contracts and architectural decisions. Open choices travel in the draft
to the caller's gate, each with options and a recommendation.
