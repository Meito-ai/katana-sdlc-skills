---
name: survey-area
description: "Survey the code, knowledge base and verification pack a backlog item touches, and return area notes, including the prefactoring that would ease the change. Use before drafting, slicing or reproducing an item."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/f3fc5632/skills/engineering/triage"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Survey area

Read the part of the repo a backlog item touches, and write down what the steps after it build on:
the words the knowledge base uses, the decisions already recorded, the code and tests in the area, and
what would make the change easy. Drafting an issue, slicing an epic and reproducing a bug all start from
these notes, so each reads the area once.

The skill reads the repo and returns the notes.

## Inputs

Each input that holds text takes it inline or as the path of a file holding it.

- **`item`** (required): the item: an idea, a restatement, an epic's card and PRD, or a bug report,
  with any comments.
- **`knowledge-base`** (optional): the path of the repo's knowledge base, a directory or a file. Without
  it, the notes say there is none.
- **`verification-map`** (optional): the path of the repo's verification pack directory, as the
  caller resolved it: a `README.md` runbook per surface with a `## Feature Index` table, and one
  `features/<id>.md` per feature naming its entry points, source paths, shared dependencies and
  `## Cases`. Absent or `none` means no pack, and the notes leave it out.
- **`workspace`** (optional): the workspace bindings `resolve-workspace` returned, or ones the caller
  wrote in its format: `Workspace:`, then a `## <name>` section per repo with `Role:`, `Checkout:` or
  `Path:`, and `Evidence:` for a target or dependency. A field left out is unknown, not an error. With
  it, the skill reads each target and dependency at its checkout and never reads the factory repo's
  `## Other Repos`. Without it, or with `Workspace: single`, the skill surveys the current repo alone.
- **`expected`** (optional): the behaviour a bug report expects. With it, the skill searches for code or
  tests that already produce it.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

Returns the area notes inline, above its result line, in the shape of [Area notes](#area-notes).

- **`output`** (optional): a path to write the notes to as well.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done`, or `done: <output>` when `output` was passed.
- `decision needed`: none. What the area holds is a fact to find, not a choice; a repo that may be a
  new target is an `open:` line in the notes, for the caller to settle.
- `blocked`: `blocked: <reason>`: `missing <input>`, or an `item` that is empty.

## Steps

### 1. Knowledge base

Read the parts the item touches: the glossary terms it uses or should use, the recorded decisions
(ADRs, design notes) that constrain it, the definition of done, and the release or compatibility rules
(a versioning policy, a bump table). With no `knowledge-base`, write `none` and carry on.

### 2. Code

Read the code in the area the item touches and the tests that cover it, in this session. Name each file
or module read by its interface, and what it does for the item.

With a `factory` `workspace`, read each `target` and `dependency` at its `Checkout:` (with none, through
`git -C <Path> show <Default branch>:<file>`), and name what you read `<repo>:<path>`. A repo with
`Available: no` is an evidence gap: say so under `## Code read`. Then write `## Repository scope`: a row
per target and dependency, with the bindings' evidence and the recorded decisions that apply,
qualified by their owning repo. A repo the code shows the item relies on, and the bindings leave out
or `unrelated`, becomes a `dependency` row with `code:` or `map:` evidence. Never add a `target`: a repo
the item seems to change beyond the targets gets an `open:` line under the table, for the caller.

### 3. Reference behaviour

Only when the item cites a workflow, product or implementation as a model. Before the notes propose
any scope or architecture, read its primary documentation or source (the upstream docs, code or
release notes, not a summary), and note for each reference what it actually does, what needs
configuration, which behaviour fits this repo, what conflicts with local constraints, and what stays
unverified. A missing local installation never shows a capability is absent: mark it unverified.

### 4. Verification map

Only with `verification-map`. Read its `## Feature Index`, then the feature files whose entry points,
source paths or shared dependencies the item touches. Cite each by feature ID with its surface, its
entry points and its testing seams: the case IDs that drive it and how the runbook drives that
surface. With no relevant feature, say so and name the surfaces the item would touch. An unreadable
pack is a note (`unreadable: <reason>`), not a stop.

### 5. Prefactoring

"Make the change easy, then make the easy change." Name each refactor that would make the item's change
easy, and the tests that would hold it in place.

### 6. Already works

Only with `expected`. Search the code and tests for the expected behaviour by domain concept, not just
the item's wording, and records where it looked. A passing test or a code path that already produces
the behaviour is a match; name each one.

### 7. Return

Return the notes, writing them to `output` too when passed. Then `done`, or `done: <output>`.

## Area notes

```markdown
Knowledge base: <path> | none

## Glossary terms
- <term>: <its meaning, as the glossary defines it>

## Recorded decisions
- <decision>: <its source, and how it constrains the item>

## Repository scope
Home: <factory repo>

| Repo | Role | Evidence | ADRs |
|---|---|---|---|
| <repo> | target | item: <what the item changes there> | ADR-<n> (<owning repo>) |
| <repo> | dependency | code: <module> calls <interface> | none |

- open: <repo> may be a target: <evidence>

## Definition of done
<link> | none

## Release rules
- <the rule, and its source> | none

## Code read
- <module or interface>: <what it does for the item>

## Tests read
- <test>: <what it covers>

## Verification map
- <feature-id> (<surface>): entry points <...>; seams <case IDs, and how the runbook drives them> | none relevant; the item touches <surfaces> | unreadable: <reason>

## Reference behaviour
- <reference>: Source read: <URL or path>. Does: <behaviour, default vs configured>. Needs configuration: <...>. Fits: <...>. Conflicts: <...>. Unverified: <...>

## Prefactoring
- <refactor>: <why it makes the change easy> | none

## Already works
- <match>: <the test or code path> | none found; looked in <where>
```

`## Reference behaviour` appears only when the item cites a model, `## Repository scope` only with a
`factory` `workspace`, `## Verification map` only when
`verification-map` was passed, and `## Already works` only when `expected` was passed.
