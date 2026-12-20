---
name: survey-area
description: "Survey the code, knowledge base, tests and past decisions a backlog item touches, and return reusable area notes including helpful prefactoring. Use before drafting, slicing or reproducing."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/f3fc5632/skills/engineering/triage"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Survey area

Read the part of the repo a backlog item touches and summarize what later steps build on: glossary
terms, recorded decisions (ADRs), relevant code and tests, and prefactoring that would make the
change easy. Drafting a spec, slicing an epic, and reproducing a bug all build on these notes so the
area is read once.

## Steps

### 1. Knowledge base

Read the parts of the knowledge base the item touches (the path from `Knowledge base:` or `docs/`, if
present): glossary terms, accepted ADRs or design notes that constrain the work, the definition of
done, and any release or compatibility rules. If none exists, note `none` and continue.

### 2. Code and tests

Read the relevant code and tests in this session, naming each module or interface and what it does
for the item.

In a factory repo (using `resolve-workspace` bindings), read each `target` and `dependency` at its
`Checkout:` (or via `git -C <Path> show <Default branch>:<file>`), qualifying paths as
`<repo>:<path>`. Note any unavailable repo as an evidence gap under `## Code read`. Record a
`## Repository scope` table with each target and dependency, its evidence, and applicable ADRs. A
newly discovered repo the code depends on becomes a `dependency` row; a repo the item might need to
change beyond declared targets gets an `open:` note for the caller to confirm.

### 3. Reference behaviour (when citing a model)

Only when the item cites an external workflow, product, or implementation as a model: read its
primary documentation or source (not a secondary summary) and record what it actually does, what
requires configuration, what fits this repo, what conflicts with local constraints, and what stays
unverified.

### 4. Prefactoring

"Make the change easy, then make the easy change." Note any refactor that would simplify the change
and the tests that guard it.

### 5. Already works (for bug reports)

When an expected behaviour is given for a bug report, search the code and tests by domain concept
(not just the report's wording) for any existing test or path that already produces that behaviour,
and record where you looked.

## Area notes shape

```markdown
Knowledge base: <path> | none

## Glossary terms
- <term>: <meaning>

## Recorded decisions
- <decision>: <source and constraint>

## Repository scope  (factory repo only)
Home: <factory repo>

| Repo | Role | Evidence | ADRs |
|---|---|---|---|
| <repo> | target | item: <what changes> | ADR-<n> (<owning repo>) |
| <repo> | dependency | code: <module> calls <interface> | none |

- open: <repo> may be a target: <evidence>

## Definition of done
<link> | none

## Release rules
- <rule and source> | none

## Code read
- <module or interface>: <what it does for the item>

## Tests read
- <test>: <what it covers>

## Reference behaviour  (when a model is cited)
- <reference>: Source read: <URL/path>. Does: <...>. Needs configuration: <...>. Fits: <...>. Conflicts: <...>. Unverified: <...>

## Prefactoring
- <refactor>: <why it helps> | none

## Already works  (for bug reports)
- <match>: <test or code path> | none found; looked in <where>
```
