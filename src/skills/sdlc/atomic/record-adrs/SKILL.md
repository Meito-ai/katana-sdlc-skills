---
name: record-adrs
description: "Commit the architecture decision records an issue needs: its approved ADR drafts, and one for each significant decision no ADR records yet. Use before an issue's code is written."
disable-model-invocation: true
---

# Record ADRs

Commit the ADRs a change needs before its code: decisions recorded first, so the build follows a record
rather than inventing one. The skill writes ADR files where the repo keeps them and commits them. An
accepted ADR stays as it is: a new ADR supersedes it.

## Inputs

- **`conventions`** (required): the path of the file that says where the repo keeps its ADRs, their
  format and statuses, and when one is written: `AGENTS.md` / `CLAUDE.md`, or the knowledge-base doc they
  name.
- **`approved`** (optional): the paths of files holding the ADR drafts approved for this change: an
  ADR draft each, or a design draft whose `## Proposed ADRs` were approved.
- **`issue`** (optional): the path of the issue being built.
- **`prd`** (optional): the path of its epic's PRD, whose implementation decisions may need a backfill.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): the path the list of ADRs is written to: each ADR committed, with its path,
  its title and its commit, or `none`.

Writes its ports only on `done`, overwriting any file there, and no other file. The ADRs themselves go
into commits.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`. A repo whose conventions keep no ADRs ends `done` with `none`.
- `decision needed`: none. Whether a decision has significant impact is judged by the rules below; a
  decision the issue does not settle is not recorded here.
- `blocked`: `blocked: <reason>`: `missing <input>`, `output overwrites <input>`, or
  `uncommitted changes` when the working tree holds changes apart from the paths passed to the skill.

## Steps

### 1. Record

1. Commit each ADR in `approved`, in the repo's format and directory, with status accepted.
2. With a PRD, commit an accepted ADR for each implementation decision of significant impact that the
   issue implements and no ADR records yet: a backfill.
3. Stage the ADR files by name, `git add <path>` for each, so nothing else in the worktree is committed.
   One commit, `docs: record ADRs for <issue>`.

### 2. Write

Write the list to `output`. Then `done: <output>`.

## Significant impact

Use the repo's own criteria from `conventions`. Without them, follow
[Spotify's](https://engineering.atspotify.com/2020/04/when-should-i-write-an-architecture-decision-record):
an ADR for every decision of **significant impact**, big or small.

- **A new answer**: the change settles a problem the repo has no accepted answer to, such as a new
  pattern, library or module boundary, or a reversal of an accepted ADR.
- **A backfill**: the change follows an accepted answer that no ADR records yet.
