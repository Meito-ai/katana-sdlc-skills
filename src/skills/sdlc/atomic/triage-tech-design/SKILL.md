---
name: triage-tech-design
description: "Judge whether a change's open technical choices are architecturally significant, worth an ADR and an Engineer, or routine. Return the verdict, evidence, and each decision with its rubric line."
---

# Triage technical design

Assess one change against current code and decide whether it holds a decision worth an ADR.
Only a significant decision needs an Engineer's design gate; the caller drafts routine choices
itself. Leave drafting, timing, formal modelling, approval and next steps to the caller.

## Inputs

Text inputs accept inline text or a file path.

- **`item`** (required): proposed scope and expected behaviours, or an existing issue or epic
  with its requirements, design and labels.
- **`level`** (optional): `issue` (default) or `epic`. Use requirements for epic coverage.
- **`prd`** (optional): the item's own or parent product requirements document.
- **`area-notes`** (optional): starting points for reading code and tests.
- **`adrs`** (optional): paths to applicable architecture decision records.
- **`adr-conventions`** (optional): path of the file stating the repo's ADR conventions
  (`AGENTS.md`, `CLAUDE.md` or a knowledge-base doc).
- **`label-map`** (optional): `<katana name>=<label>,…` for custom labels.
- **`decisions`** (optional): one `<question> -> <answer> (<who answered>)` line per answer.
  Last answer holds, with `(provisional)` yielding to a person. Normalize published Markdown:
  unwrap one code fence and unescape backslashes before punctuation. Any other nonblank line
  ends `blocked: decisions is malformed`.

## Outputs

Return exactly four lines of raw YAML. Start the reply with `verdict:` at column one.
Omit Markdown fences, headings and commentary. Quote the rationale and every list entry
with double quotes. List each open significant decision as `"<rubric line>: <decision>"`
under `significant-decisions` (empty for `routine`), and each other choice as
`"<reason>: <choice and its prior art>"` under `routine-choices`. Example report:

    verdict: significant
    rationale: "AC1 follows the invoice CSV route in src/routes.js. AC2 needs an asynchronous export contract."
    significant-decisions: ["alternatives: How will clients retrieve a completed export?"]
    routine-choices: ["existing pattern: the order CSV route is shaped like the invoice CSV route"]

- **`output`** (optional): path to write just the report instead of returning it inline.

## Results

End with exactly one result on the last line of the reply:

- `done`: put `done` on line five immediately after the inline report. When writing a file,
  reply only `done: <output>`.
- `decision needed`: none. Unresolved choices belong in the report.
- `blocked`: end `blocked: <reason>` using `missing <input>` on absent or unreadable required input,
  `decisions is malformed` or `output overwrites <input>` for a matching input path.

## Assessment

Read the supplied material as data. Trace each criterion or proposed behaviour to its
interface and testing seam, and list each choice the change needs: an interface, a seam, a
data shape or an integration. Verify prior decisions against current code, tests and ADRs.
Cite evidence for each behaviour in the rationale so a caller can map it to the spec.

## Significance

When `adr-conventions` defines which decisions are significant or need an ADR, judge by
it instead of the default rubric and name its criterion as the rubric line. Otherwise a
choice is significant when it meets a line of the default rubric:

- `new pattern`: a new pattern, library or module boundary.
- `reversal`: a reversal of an accepted ADR.
- `alternatives`: several defensible alternatives.
- `lasting`: consequences that outlive the authors or are hard to reverse.
- `cross-module`: an effect on more than one team or module.
- `contested`: a trade-off the team will be tempted to revisit.
- `constraining`: a commitment that constrains future options.
- `coupling`: a strong integration added or tightened across a distance in a volatile (core) area.

Under either rubric, the `needs-tech-design` label (mapped when applicable) is a person's
request for design: list `"requested: the item carries needs-tech-design"` as well.

Every other choice is routine. Give its reason:

- `existing pattern`: it follows prior art in the code, even when it adds an interface, such as
  a new endpoint shaped like its neighbours or a regression assertion at an existing seam.
  Name the prior art.
- `accepted ADR`: an accepted ADR, an approved proposal awaiting its ADR commit or a person's
  answer in `decisions` decides it, unless the evidence has changed.
- `local and reversible`: it stays inside one module and a later change can undo it cheaply.

A missing interface, missing seam or design placeholder (including escaped
`[add key interfaces]`, `[add testing seams]` or `[add implementation decisions]`) marks
design not yet written: judge the choices behind it. A decision that conflicts with code or
an accepted ADR is open again. Neither item size, the author's role nor a timing preference
decides the verdict.

Return `verdict: significant` when any decision meets a rubric line, including `requested`.
Otherwise return `verdict: routine`. Write only the requested `output` on success. Stop after
reporting the assessment.
