---
name: triage-design
description: "Triage whether an issue's design is settled before it is built: read the code down to each testing seam and return one verdict, Design: settled or Design: needed, with its reason. Use before building an issue, or as the design triage step of an unattended run."
---

# Triage design

Decide whether an issue can be built as written, or needs its design settled first. The verdict and its
reason go into the PR, where a reviewer can challenge them. The skill reads files and the code, and
writes one verdict. It never drafts the design and never asks anyone anything.

## Inputs

- **`issue`** (required): the path of the issue (an epic built as an issue counts), as it now stands.
- **`prd`** (optional): the path of its epic's PRD, or the epic's own.
- **`adrs`** (optional): the paths of the accepted ADRs.
- **`label-map`** (optional): `<katana name>=<label>,…`, when the repo names `needs-design` otherwise.

A missing or unreadable required input ends the run as `blocked: missing <input>`. The skill never
infers one.

## Outputs

- **`output`** (required): the path the verdict is written to.

The skill writes its port only when it ends `done`, and overwrites a file already at its path. After any
other result, the port's path is as the caller left it. It writes no other file.

## Results

The skill ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`. The file's first line is the verdict, and the reason follows.
- `decision needed`: never. A design that needs a decision is `Design: needed`, and the decision is the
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
  `[add implementation decisions]`) or `needs-design` label is left; every seam reaches its criteria, and
  exists in today's code or is defined by `## Key interfaces` (an epic's `## Implementation decisions`);
  and the build needs no new decision of significant impact: no new pattern, library or module boundary,
  and no reversal of an accepted ADR.
- **`Design: needed`**: anything else. The reason names what is open: the placeholder, the seam that
  reaches no criterion, or the decision.

Write the verdict to `output`. Then `done: <output>`.
