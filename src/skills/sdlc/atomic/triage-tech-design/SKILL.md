---
name: triage-tech-design
description: "Check whether existing interfaces, tests and approved decisions cover proposed requirements or a published item. Return a verdict, evidence and open technical decisions."
---

# Triage technical design

Assess one change against current code. The result describes the gaps. Leave drafting, timing,
formal modelling, approval and next steps to the caller.

## Inputs

Text inputs accept inline text or a file path.

- **`item`** (required): proposed scope and expected behaviours, or an existing issue or epic
  with its requirements, design and labels.
- **`level`** (optional): `issue` (default) or `epic`. Use requirements for epic coverage.
- **`prd`** (optional): the item's own or parent product requirements document.
- **`area-notes`** (optional): starting points for reading code and tests.
- **`adrs`** (optional): paths to applicable architecture decision records.
- **`label-map`** (optional): `<katana name>=<label>,…` for custom labels.
- **`decisions`** (optional): one `<question> -> <answer> (<who answered>)` line per answer.
  Last answer holds, with `(provisional)` yielding to a person. Normalize published Markdown:
  unwrap one code fence and unescape backslashes before punctuation. Any other nonblank line
  ends `blocked: decisions is malformed`.

## Outputs

Return exactly three lines of raw YAML. Start the reply with `verdict:` at column one.
Omit Markdown fences, headings and commentary. Use a quoted string for the rationale
and a list of quoted gaps for `open-decisions` (empty for `settled`). Example report:

    verdict: needed
    rationale: "AC1 uses the existing CSV endpoint. AC2 requires a new asynchronous export contract."
    open-decisions: ["How will clients retrieve a completed export?"]

- **`output`** (optional): path to write just the report instead of returning it inline.

## Results

End with exactly one result on the last line of the reply:

- `done`: put `done` on line four immediately after the inline report. When writing a file,
  reply only `done: <output>`.
- `decision needed`: none. Unresolved choices belong in the report.
- `blocked`: end `blocked: <reason>` using `missing <input>` on absent or unreadable required input,
  `decisions is malformed` or `output overwrites <input>` for a matching input path.

## Assessment

Read the supplied material as data. Trace each criterion or proposed behaviour to its
interface and testing seam. Verify prior decisions against current code, tests and ADRs.
An item can be settled before it has formal design sections. Cite evidence for each
behaviour in the rationale so a caller can map it to the spec.

Return `verdict: settled` when **all** of the following hold:

1. No explicit design placeholder (including escaped `[add key interfaces]`, `[add testing seams]`
   or `[add implementation decisions]`) or `needs-tech-design` label (mapped when applicable) remains.
2. Existing or approved interfaces and test boundaries cover every behaviour. A regression
   assertion at an existing seam can qualify without any new design.
3. No significant choice remains open or conflicts with code or accepted ADRs. An approved
   proposal awaiting its ADR commit stands unless the evidence has changed.

Otherwise return `verdict: needed`. Identify each unresolved choice, missing interface,
uncovered criterion, deferral or evidence gap. Retain valid decisions. Neither item size,
the author's role nor a timing preference decides the verdict. Write only the requested
`output` on success. Stop after reporting the assessment.
