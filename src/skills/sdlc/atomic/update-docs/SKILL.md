---
name: update-docs
description: "Bring a repo's knowledge base up to date with a committed change: update each existing doc whose contract, concept or procedure the change altered so that it describes the built code, commit the updates, and return the list. Use after building a change and before verifying it, or as the docs step of an unattended run."
---

# Update docs

Keep the knowledge base true to the code: after a change is built, each doc it made stale describes the
built code again. The docs come before verification, so that a review reads them too. The skill edits
existing docs and commits them. It writes no new doc, records no decision (that is an ADR's job) and
never asks anyone anything.

## Inputs

- **`knowledge-base`** (required): the path of the repo's knowledge base, a directory or a file.
- **`base`** (required): the ref the change is measured from.
- **`issue`** (optional): the path of the issue the change implements.

A missing or unreadable required input ends the run as `blocked: missing <input>`. The skill never
infers one.

## Outputs

- **`output`** (required): the path the list of updated docs is written to: each doc with what changed
  in it and its commit, or `none`.

The skill writes its port only when it ends `done`, and overwrites a file already at its path. After any
other result, the port's path is as the caller left it. Apart from its doc commits, it writes no other
file.

## Results

The skill ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`, `none` included.
- `decision needed`: never. A doc either describes the built code or is updated until it does.
- `blocked`: `blocked: <reason>`: `missing <input>`, `output overwrites <input>`, or
  `uncommitted changes` when the working tree holds changes apart from the paths passed to the skill.

## Steps

### 1. Update

Read the change (`git diff <base>...HEAD`) and the knowledge base. Update each doc in the knowledge base
whose contract, concept or procedure the change altered, so that it describes the built code: a renamed
term in the glossary, a changed interface, a new step in a procedure. Leave a doc that is still true
alone. Stage the docs by name and commit them, `docs: update <docs> for <the change>`.

Done when no doc the change made stale is left.

### 2. Write

Write the list to `output`. Then `done: <output>`.
