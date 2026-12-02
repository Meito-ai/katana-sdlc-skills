---
name: reproduce-bug
description: "Reproduce a restated bug report the cheapest way that still exercises the reported path, and report one outcome with its evidence: confirmed (the observed against the expected behaviour, and the code path), insufficient detail or failed, with triage notes for the reporter when it is not confirmed. Leaves no scratch file behind. Use when a bug report needs reproducing, or as the reproduction step of an unattended run."
---

# Reproduce bug

Follow a bug report's steps and say what happened. Reproduction ends at **where** the wrong behaviour
shows: **why** it happens is the implementer's question. The skill never edits the repo's code, never
commits, and never asks anyone anything: what it cannot establish becomes a question in the triage
notes, for whoever calls it to put to the reporter.

The three reproduction outcomes and the triage notes are adapted from the `triage` skill of
`mattpocock/skills` at `f3fc5632` ([licence](LICENSE-mattpocock-skills)).

## Inputs

- **`restatement`** (required): the path of the bug's restatement `restate-input` wrote: steps,
  expected, actual and environment.
- **`area-notes`** (optional): the path of the area notes `survey-area` wrote: the code and tests in the
  area.
- **`decisions`** (optional): the path of the run's decisions file, one line per settled answer:
  `<question> -> <answer> (<who answered>)`. Details supplied since the report count as sourced, and
  facts an earlier round of triage notes established stay established.
- **`reporter`** (optional): the reporter's handle, for the triage notes.

A missing or unreadable required input ends the run as `blocked: missing <input>`. The skill never
infers one.

## Outputs

- **`output`** (required): the path the [report](#report) is written to.
- **`triage-notes`** (required): the path the [triage notes](#triage-notes) are written to, written only
  when the outcome is not `confirmed`.

The skill writes its ports only when it ends `done`, and overwrites a file already at a port's path.
After any other result, every port's path is as the caller left it. Its scratch work goes in a
temporary directory outside the repo (`mktemp -d`), and it removes every scratch file it created before
it ends, whatever the result.

## Results

The skill ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`, whatever the outcome. The report's first line names it.
- `decision needed`: never. Whether to ask the reporter or stop after a failed reproduction is the
  caller's choice; the report and the notes give it what it needs.
- `blocked`: `blocked: <reason>`: `missing <input>` (with no `output` or `triage-notes`, that port), or
  `output overwrites <input>` when a port is the path of one of the inputs.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails: a missing required input, `output` or
`triage-notes`; a port that is one of the inputs.

### 2. Reproduce

Follow the steps the cheapest way that still exercises the reported path: run the command, call the
public interface from a scratch script or a throwaway test, query the data. Every scratch file goes in
the temporary directory. Record what was run, in which environment, and what came out.

### 3. Clean up

Delete the temporary directory, and anything else the run created. `git status --porcelain` shows the
same as before the run.

### 4. Write

Write the [report](#report) to `output` and, when the outcome is not `confirmed`, the
[triage notes](#triage-notes) to `triage-notes`. Then `done: <output>`.

## Report

The first line names the outcome: `Reproduction: confirmed`, `Reproduction: insufficient detail` or
`Reproduction: failed`. Then its evidence:

- **Confirmed**: the observed output against the expected one, and the **code path**: the entry point
  and the interface where the wrong behaviour first shows.
- **Insufficient detail**: the steps can't be run as written. Each missing fact.
- **Failed**: the steps ran and behaved correctly. What was tried, and where.

Below the evidence, what was run and when, for the issue's sources.

## Triage notes

```markdown
## Triage notes

**Reproduction:** <failed | insufficient detail>, <date>. <what was tried, in what environment>

**What we've established so far:**

- <fact, with its source>

**What we still need from you (<reporter's handle>):**

- <question>
```

"Established" carries everything settled so far, earlier rounds included, so the work isn't lost. Each
question names the missing fact and how to get it ("Which version does `app --version` print?"), never
"please provide more info". After a failed reproduction, there is a question for every condition that
may differ from the reporter's.
