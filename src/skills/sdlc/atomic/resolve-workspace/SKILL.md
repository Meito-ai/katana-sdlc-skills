---
name: resolve-workspace
description: "Resolve the repositories a work item spans from the current repo or its factory repo: identities, roles, local checkouts, instructions, commands, standards, ADRs and verification map. Use before surveying or implementing."
---

# Resolve workspace

Turn the repo a run starts in into **workspace bindings**: every repo the work item may touch, the
role each plays, where it is checked out on this machine, and the instructions, standards, ADRs and
commands that hold there. Bindings are local facts, recomputed on every machine; the portable record
of the same roles is a spec's `## Repository scope` section, which this skill reads as `scope`.

Two rules settle every role:

- A **dependency** is a fact: the registry, the code or the verification map shows the item relies on
  it. Record it without a decision.
- A **target**, a repo the item changes, is a decision: it comes from the item, from `decisions`, or
  from `scope`. A target the evidence leaves open is the one `decision needed`.

The skill reads; it never writes into a checkout, runs a repo's commands, or fetches.

## Requirements

`git`, and `node` for the bundled script. Calls no other skill.

## Inputs

Each input that holds text takes it inline or as the path of a file holding it.

- **`home`** (optional): the path of the repo to start from: a plain clone, a bare-clone container or
  any of its worktrees. Default: the root of the current repository.
- **`item`** (optional): the work item: an idea, an issue, a PRD, a bug restatement or a report. Roles
  come from it, the code and the map.
- **`scope`** (optional): a recorded `## Repository scope` section, such as the issue's or its parent
  PRD's. Its roles hold unless the code contradicts them.
- **`decisions`** (optional): `<question> -> <answer> (<who answered>)` lines; the last line for a
  question holds, and `(provisional)` holds until a person answers. Normalized published Markdown
  (unwrap one code fence, unescape `\` before punctuation).

With neither `item` nor `scope`, every linked repo is `unrelated`: the bindings then only map the
workspace.

## Outputs

Returns the bindings inline, above its result line, in the format of [bindings.md](bindings.md).

- **`output`** (optional): a path to write the same bindings to as well, only on `done`.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done`, or `done: <output>` when `output` was passed. An unavailable repo still ends `done`,
  with its `Available:` and `Effect:` lines: the caller decides what an unavailable target means.
- `decision needed`: a linked repo's role is open between `target` and `dependency` or `unrelated`,
  and neither `scope` nor `decisions` settles it. One question per run; the caller adds the answer to
  `decisions` and reruns:

  ```
  Options: target | dependency | unrelated
  Recommendation: <option> - <evidence>
  decision needed: Is <name> a change target of this item?
  ```

- `blocked`: `blocked: <reason>`: `missing home` (the path is no git repository, and no single repo
  in that folder carries the factory-repo marker), `decisions is malformed`, or
  `output overwrites <input>` when `output` is an input's path.

## Steps

### 1. Inventory

```bash
node <skill-dir>/scripts/inventory.mjs <home>
```

It prints JSON: `teamFolder`, `home` and the scanned `repos`. `home` is null when `<home>` is no repo
and no single repo in that folder carries the marker: end `blocked: missing home`.

`home.workspace` is `factory` when the home's `AGENTS.md` holds the `<!-- factory-repo:start -->`
block, else `single`; the directory name never decides it. In a `factory` workspace, each entry of
`home.pointers` is one linked repo, read from the block's `## Other Repos` lines and the area files
it links: its `name` (the identity everywhere), `remote`, `path`, `exists`, `layout`, `worktrees`,
`defaultBranch`, `checkout`, `branch` (a plain clone's current one), `remoteMatches`, `foundRemote` and
`foundAt`. A plain clone off its default branch has no `checkout`, like a container with no worktree there. In a `single` workspace,
the home is the one repo, with `Role: target`.

Done when every pointer has its `Path`, `Layout`, `Checkout`, `Worktrees`, `Default branch` and
`Available` lines as [bindings.md](bindings.md) maps them.

### 2. Home facts

Read the home at `home.worktree`, else at its HEAD (`git -C <home.path> show HEAD:<file>`):

- **Knowledge base**: the `Knowledge base:` line in the katana block of `AGENTS.md` / `CLAUDE.md`;
  else where `AGENTS.md` / `CLAUDE.md` say the docs live; else a `docs/` directory; else `none`.
- **Standards**: `AGENTS.md`, `CLAUDE.md` when it does not import `AGENTS.md`, and every coding
  standard, glossary or definition of done they name.
- **ADRs**: the accepted decision records in the knowledge base. A superseded or rejected one is left
  out.
- **Map**: the `Verification:` line under `### Implementation` in the katana block of `AGENTS.md`,
  else `CLAUDE.md`. `none` or no line is `Map: none`.

These are shared: every repo inherits them.

### 3. Repo facts

For the home in a `single` workspace, and for each available linked repo, read at its `checkout`, or
with no checkout at its default branch (`git -C <path> show <defaultBranch>:<file>`). Read only.

- **Instructions**: `AGENTS.md` and `CLAUDE.md`, whichever exist.
- **Standards**: `CONTRIBUTING*`, `CODING_STANDARDS*`, and the standards its instructions name.
- **ADRs**: its own accepted decision records.
- **Commands**: one per kind (`lint`, `typecheck`, `build`, `test`, `single-test`, `e2e`, `mutation`),
  found in this order: its instructions (a `Checks:`, `E2E:` or `Mutation:` line in a katana block
  first), then CI workflows, then manifests and tool configs (`package.json` scripts, `Makefile`,
  `pyproject.toml`, ...). Each carries its source. A kind with no command found is left out.

A repo needs no katana block, no `apm.yml` and no skill of its own: plain instructions, CI and
manifests are enough.

### 4. Roles

Settle each linked repo's role in this order, stopping at the first that applies, and write each
fact behind it as an `Evidence:` item:

1. **`decisions`**: an answer to `Is <name> a change target of this item?` holds (`decision:`).
2. **`scope`**: a row for the repo keeps its role and evidence (`scope:`), unless the code now
   contradicts a `dependency` row, which then follows rule 4. A newly needed target never comes from
   code alone.
3. **Target from the item**: the item names the repo, or names behaviour only that repo's code holds
   (`item:` quoting the words, then `code:` naming the module or interface).
4. **Dependency from the evidence**: a target's code calls the repo (a client, an import, an API
   path), the registry's `what` names it as what a target uses, or a map feature names it as a shared
   dependency (`code:`, `registry:` or `map:`).
5. **Open**: the item points at the repo without settling whether it changes it, such as behaviour
   two repos both hold. That is the `decision needed`, recommending the role the evidence leans to.
6. Otherwise `unrelated`.

With several open, return the question whose answer settles most, and leave the rest for the rerun.

Done when every linked repo has a role, and every `target` and `dependency` at least one evidence
item.

### 5. Availability and effect

From step 1, per linked repo: `Available: yes` when it `exists` and its remote matches, or no remote
is known; else `no (<reason>)`, as [bindings.md](bindings.md) lists the reasons. An unavailable repo
gets `Effect:` by role: `blocks implementation` for a `target`, `evidence gap` for a `dependency`,
`none` for `unrelated`. List the unavailable targets on the header's `Blocking:` line.

### 6. Return

Return the bindings, the home first and the linked repos in pointer order, writing them to `output`
too when passed. Then `done`, or `done: <output>`.
