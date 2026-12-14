---
name: reproduce-bug
description: "Reproduce a restated bug report the cheapest way that exercises the reported path, and report confirmed, not run, insufficient detail or failed with its evidence. Use when a bug report needs reproducing."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/f3fc5632/skills/engineering/triage"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Reproduce bug

Follow a bug report's steps and say what happened. Reproduction ends at **where** the wrong behaviour
shows: **why** it happens is the implementer's question. The skill leaves the repo's code and history as
they are: when reproduction is not confirmed, its triage notes give the caller either the next steps
after an unreachable environment or questions to put to the reporter.

## Inputs

Each input that holds text takes it inline or as the path of a file holding it.

- **`restatement`** (required): the bug's restatement, from its caller: steps, expected, actual and
  environment.
- **`area-notes`** (optional): the area notes `survey-area` returned: the code and tests in the area.
- **`verification-map`** (optional): the path of the repo's verification pack directory, as the
  caller resolved it: a `README.md` runbook per surface with a `## Feature Index` table, and one
  `features/<id>.md` per feature naming its entry points, source paths, shared dependencies and
  `## Cases`. Absent or `none` means no pack.
- **`workspace`** (optional): the workspace bindings `resolve-workspace` returned, or ones the caller
  wrote in its format: `Workspace:`, then a `## <name>` section per repo with `Role:`, `Checkout:` or
  `Path:`. A field left out is unknown, not an error. With it, the skill never reads the factory repo's
  `## Other Repos`. Without it, or with `Workspace: single`, the skill runs in the current repo.
- **`decisions`** (optional): the settled answers, one `<question> -> <answer> (<who answered>)` line
  each. Details supplied since the report count as sourced, and facts an earlier round of triage notes
  established stay established. Read as published Markdown: unwrap one code fence, and ignore a
  backslash before punctuation. Any other non-blank line ends `blocked: decisions is malformed`.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

Returns the [report](#report) inline, above its result line, followed by the
[triage notes](#triage-notes) when the outcome is not `confirmed`.

- **`output`** (optional): a path to write the report to as well.
- **`triage-notes`** (optional): a path to write the triage notes to as well, when there are any.

Its scratch work goes in a temporary directory outside the repo (`mktemp -d`), and it removes every
scratch file it created before it ends, whatever the result.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done`, or `done: <output>` when `output` was passed, whatever the outcome. The report's
  first line names it.
- `decision needed`: none. Whether to ask the reporter or stop after a failed reproduction is the
  caller's choice; the report and the notes give it what it needs.
- `blocked`: `blocked: <reason>`: `missing <input>` or `decisions is malformed`.

## Steps

### 1. Reproduce

With a `factory` `workspace`, run in the `Checkout:` of the repo where the reported path starts (the
target the area notes or the report name), and in that repo alone. A dependency the path calls that is
not running is an evidence gap: name it in the evidence and leave it stopped. When the owning repo is
`Available: no`, the outcome is `not run`, naming it.

With `verification-map`, read its runbook and the feature whose entry points or source paths match the
reported path (the area notes may name it). When one matches, reproduce through its journey: the
surface's launch from isolated data, doctor, seeding and authentication, then the closest case's
driving steps with the report's inputs, comparing what shows with the report's expected behaviour. Data
and profiles go in the temporary directory. If a step cannot run (the doctor fails, a prerequisite or
credential source is missing, the harness cannot drive the surface), record the step, the command and
its error as the exact blocker; reproduce the cheapest other way only when that still exercises the
reported path, and otherwise the outcome is `not run` with that blocker. With no pack or no match:

Follow the steps the cheapest way that still exercises the reported path: run the command, call the
public interface from a scratch script or a throwaway test, query the data. Every scratch file goes in
the temporary directory. Record what was run, in which environment, and what came out.

### 2. Clean up

Stop only the processes the run started, following the runbook's teardown when a journey ran, then
delete the temporary directory and anything else the run created. `git status --porcelain` shows the
same as before the run, in the checkout the run used.

### 3. Return

Return the [report](#report) and, when the outcome is not `confirmed`, the
[triage notes](#triage-notes), writing each to its path too when passed. Then `done`, or
`done: <output>`.

## Report

Begin the report — and the inline reply, even when `output` is passed — with line 1 naming the
outcome: `Reproduction: confirmed`, `Reproduction: not run`, `Reproduction: insufficient detail` or
`Reproduction: failed`. Nothing comes before it, not even a sentence about cleanup or the report:
callers read the outcome from the first line. With a `factory` `workspace`, line 2 is `Repository: <name>`: the repo where the
wrong behaviour shows, or where the run started when it did not show. Then its evidence:

- **Confirmed**: the observed output against the expected one, and the **code path**: the entry point
  and the interface where the wrong behaviour first shows.
- **Not run**: a service, account, credential or data set the reproduction needs is unreachable, or a
  mapped journey's step cannot run. Name the unreachable system or the step and command, and the
  error seen.
- **Insufficient detail**: the steps can't be run as written. Each missing fact.
- **Failed**: the steps ran and behaved correctly. What was tried, and where.

Whenever a mapped journey was tried, whatever the outcome, name its feature and case IDs
(`Journey: <feature-id>/<case-id>`), any blocker it met (the step, the command and its error), and
that teardown was done.

Below the evidence, what was run and when, for the issue's sources.

## Triage notes

For `failed` or `insufficient detail`:

```markdown
## Triage notes

**Reproduction:** <failed | insufficient detail>, <date>. <what was tried, in what environment>

**What we've established so far:**

- <fact, with its source>

**What we still need from you:**

- <question>
```

"Established" carries everything settled so far, earlier rounds included, so the work isn't lost. Each
question names the missing fact and how to get it ("Which version does `app --version` print?"), rather
than "please provide more info". After a failed reproduction, there is a question for every condition
that may differ from the reporter's.

For `not run`, ask the reporter nothing about the outage; end with **Next steps** naming retry once the
unreachable system is back and a go-ahead to build without a confirmed reproduction:

```markdown
## Triage notes

**Reproduction:** not run, <date>. <what was tried, in what environment>

**What we've established so far:**

- <fact, with its source>

**Next steps:**

- Retry reproduction once <unreachable system> is back.
- Or give a go-ahead to build without a confirmed reproduction.
```
