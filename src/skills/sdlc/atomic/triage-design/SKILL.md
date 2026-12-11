---
name: triage-design
description: "Triage whether an issue's design is settled before it is built, returning Design: settled or Design: needed with its reason. Use when an issue's design may be unsettled."
disable-model-invocation: true
---

# Triage design

Decide whether an issue can be built as written, or needs its design settled first. The verdict and its
reason go into the PR, where a reviewer can challenge them. The skill reads files and the code, and
writes one verdict, leaving the design itself to `draft-design`.

## Inputs

- **`issue`** (required): the path of the issue (an epic built as an issue counts), as it now stands.
- **`prd`** (optional): the path of its epic's PRD, or the epic's own.
- **`adrs`** (optional): the paths of the accepted ADRs.
- **`label-map`** (optional): `<katana name>=<label>,…`, when the repo names `needs-tech-design` otherwise.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): the path the verdict is written to.

Writes its ports only on `done`, overwriting any file there, and no other file.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`. The file's first line is the verdict, and the reason follows.
- `decision needed`: none. A design that needs a decision is `Design: needed`, and the decision is the
  design's to settle.
- `blocked`: `blocked: <reason>`: `missing <input>`, or `output overwrites <input>` when `output` is the
  path of one of the inputs.

## Steps

### 1. Read

Read the issue, the PRD and the ADRs, then the code down to each testing seam the issue lists.

### 2. Decide

State one [verdict](#verdict) with its reason.

## Verdict

- **`Design: settled`**: no design placeholder (`[add key interfaces]`, `[add testing seams]`,
  `[add implementation decisions]`, with or without backslash escapes, as published) or
  `needs-tech-design` label is left; every seam reaches its criteria, and
  exists in today's code or is defined by `## Key interfaces` (an epic's `## Implementation decisions`);
  and the build needs no new decision of significant impact: no new pattern, library or module boundary,
  and no reversal of an accepted ADR.
- **`Design: needed`**: anything else. The reason names what is open: the placeholder, the seam that
  reaches no criterion, or the decision.

Write the verdict to `output`. Then `done: <output>`.
