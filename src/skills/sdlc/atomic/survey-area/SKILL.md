---
name: survey-area
description: "Survey the area of the codebase and the knowledge base that a backlog item touches, and write area notes: the glossary terms, recorded decisions and definition of done it meets, the code and tests read, the prefactoring that would make the change easy, and, given an expected behaviour, the code or tests that already produce it. Use before drafting, slicing or reproducing an item, or as the exploration step of an unattended run."
---

# Survey area

Read the part of the repo a backlog item touches, and write down what the steps after it build on:
the words the knowledge base uses, the decisions already recorded, the code and tests in the area, and
what would make the change easy. Drafting an issue, slicing an epic and reproducing a bug all start from
these notes, so each reads the area once.

The skill reads and writes one file. It never edits the repo and never asks anyone anything.

The already-works search is adapted from the `triage` skill of `mattpocock/skills` at `f3fc5632`
([licence](LICENSE-mattpocock-skills)).

## Inputs

- **`item`** (required): the path of a file holding the item: an idea, a restatement, an epic's card
  and PRD, or a bug report, with any comments.
- **`knowledge-base`** (optional): the path of the repo's knowledge base, a directory or a file. Without
  it, the notes say there is none.
- **`expected`** (optional): the path of a file holding the behaviour a bug report expects. With it,
  the skill searches for code or tests that already produce it.

A missing or unreadable required input ends the run as `blocked: missing <input>`. The skill never
infers one.

## Outputs

- **`output`** (required): the path the area notes are written to, in the shape of
  [Area notes](#area-notes).

The skill writes its port only when it ends `done`, and overwrites a file already at its path. After any
other result, the port's path is as the caller left it. It writes no other file.

## Results

The skill ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`.
- `decision needed`: never. What the area holds is a fact to find, not a choice.
- `blocked`: `blocked: <reason>`: `missing <input>`, an `item` file that is empty, or
  `output overwrites <input>` when `output` is the path of one of the inputs.

## Steps

### 1. Knowledge base

Read the parts the item touches: the glossary terms it uses or should use, the recorded decisions
(ADRs, design notes) that constrain it, the definition of done, and the release or compatibility rules
(a versioning policy, a bump table). With no `knowledge-base`, write `none` and carry on.

### 2. Code

Read the code in the area the item touches and the tests that cover it, in this session. Name each file
or module read by its interface, and what it does for the item.

### 3. Prefactoring

"Make the change easy, then make the easy change." Name each refactor that would make the item's change
easy, and the tests that would hold it in place.

### 4. Already works

Only with `expected`. Search the code and tests for the expected behaviour by domain concept, not just
the item's wording, and records where it looked. A passing test or a code path that already produces
the behaviour is a match; name each one.

### 5. Write

Write the notes to `output`. Then `done: <output>`.

## Area notes

```markdown
Knowledge base: <path> | none

## Glossary terms
- <term>: <its meaning, as the glossary defines it>

## Recorded decisions
- <decision>: <its source, and how it constrains the item>

## Definition of done
<link> | none

## Release rules
- <the rule, and its source> | none

## Code read
- <module or interface>: <what it does for the item>

## Tests read
- <test>: <what it covers>

## Prefactoring
- <refactor>: <why it makes the change easy> | none

## Already works
- <match>: <the test or code path> | none found; looked in <where>
```

`## Already works` appears only when `expected` was passed.
