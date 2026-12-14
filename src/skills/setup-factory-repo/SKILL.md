---
name: setup-factory-repo
description: "Build or refresh a factory repo: inventory a team's repos, settle decisions, show one plan for approval, then move shared skills and docs in, remove the copies from each child repo, and commit locally."
disable-model-invocation: true
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Setup Factory Repo

One repo holding the skills, `AGENTS.md` and shared docs a team's agents need everywhere, with
pointers to every other repo. The first run starts from the folder that holds a team's repos; a
rerun starts from inside the factory repo. Nothing is pushed, and nothing is written before the user
approves the plan.

For the first run, install this skill user-scope (`apm install -g`): no repo exists yet whose
`apm.yml` could hold it. The factory repo's manifest then declares it ([apm-manifest.md](apm-manifest.md)),
so a rerun, or a teammate, uses that copy. No child repo's `apm.yml` declares it.

Implements the "Home Repo" pattern from
[aihero.dev/the-home-repo-pattern](https://www.aihero.dev/the-home-repo-pattern), under this repo's
own name for it: a factory repo.

## Requirements

- **apm >= 0.32.0.**
- **git**, required. **`gh`**, optional: without it, a repo's visibility stays `unknown` and its
  default branch is read from `git symbolic-ref` instead.

## Pointer format

The factory repo's `AGENTS.md` carries one managed block, between `<!-- factory-repo:start -->` and
`<!-- factory-repo:end -->`: a `## Other Repos` heading, then one pointer line per chosen repo -- or,
past about 20 repos, one `## Other Repos` heading per area file under `docs/repos/`, linked from the
block instead -- then a `## Working in another repo` section.

Each pointer line is:

    <name> (<what it is>): ../<dir>. Clone from <remote> if missing.

`../<dir>` is relative to the factory repo itself, which is its container in the bare-clone layout,
never one of its worktrees: every repo sits beside it, in the team folder. The managed block states
that sentence too, under `## Other Repos`.

`<dir>` is the repo's directory name, or `<owner>-<name>` when two chosen repos share a name.
`<remote>` is the inventory's `remote`, which names the real host: the user's `insteadOf` rewrites
undone, never an SSH alias only one machine resolves.

Every bare-clone repo's pointer carries the sentence `Bare-clone layout.` after the pointer line's
own text. A pointer without it means a plain clone. A repo with no commit in the last 90 days also
carries `Likely stale.`, in either order.

## 1. Inventory the repos

```bash
node <skill-dir>/scripts/inventory.mjs .
```

Run it from the folder holding the team's repos on a first run, and from the root of any clone or
worktree of the factory repo on a rerun: it scans the team folder it finds from there, and prints it as
`teamFolder` beside the `repos` it found. Each repo's `remote` names the real host; `rawRemote` is
the URL as git reports it on this machine. `factoryRepo: true` marks a repo whose `AGENTS.md` carries
the `<!-- factory-repo:start -->` block, read from a bare-clone container's HEAD too. `home` is that
factory repo's registry, the pointers its block and area files record, each with where it is on disk;
null when no repo carries the block.

Read [existing-factory-repo.md](existing-factory-repo.md) first when a repo has `factoryRepo: true`,
is named `<org>-factory`, is tagged `factory-repo` in its own `apm.yml` `keywords:`, or when this
run is a rerun: it changes what "new" means below.

Settle, in rounds as [interview.md](interview.md) describes, in this order, leading with the recommendation:

1. **Repos in or out.** List every entry the script found, with its remote, visibility, last commit
   date and layout. Recommend all in.
2. **A remote for every unresolved alias.** A chosen entry with `unresolvedAlias: true` has an SSH
   host only this machine's `~/.ssh/config` resolves, and no `insteadOf` rule maps it back, so its
   `remote` would fail for a teammate. Ask for the remote to write; recommend the same `owner/name`
   on the public host that alias stands for (`git@github.com:<owner>/<name>.git`).
3. **The factory repo's name, and new or adopted.** Default `<org>-factory`, `<org>` the chosen
   repos' majority remote owner, lowercased. No majority: ask. A repo
   [existing-factory-repo.md](existing-factory-repo.md) flagged: offer to adopt it.
4. **Personal or shared with a team.**
5. **Harnesses.** The apm `targets:` this team runs (`agent-skills` plus one per harness picked).

Done when every listed repo has an in/out answer, every unresolved alias a remote, and the factory
repo has a name, a new-or-adopted
answer, an owner and its targets.

## 2. Inventory the material

Across the chosen repos and the user's own skill folders (wherever the user's harnesses keep
authored, non-marketplace skills), find every skill, `AGENTS.md`, `CLAUDE.md` and agent-facing doc
(coding standards, glossary, ADRs). Never read a `.env` file or another secret file while doing this.
Read files only: never install, build, launch or doctor a child repo's product.

Sort each item into exactly one bucket:

- **shared** -- the same, or near-duplicate, item appears in more than one chosen repo, or at
  user level and in a repo;
- **duplicate** -- several near-duplicate copies of a shared item; diff them and mark the newest
  (by its own last-modified commit) as the one that moves;
- **repo-specific** -- a hook, script or CI step in that repo reads it by path; it never moves, even
  if a near-identical copy exists elsewhere;
- **verification pack** -- the directory a repo's `Verification:` line names, with its feature files
  and helpers: repo-specific, whatever it looks like. It and the `Verification:` line stay in that repo,
  never moved; the factory repo's own product map comes only from `/create-verification-map`;
- **installed** -- it came from a package manager or marketplace, not authored in the repo; it stays
  where it is and is declared in the factory repo's manifest instead (see
  [apm-manifest.md](apm-manifest.md)).

Done when every found item has exactly one bucket, and every duplicate has its newest copy marked.

## 3. Agree the plan

Show, and let the user edit before anything is written:

- one table, every item with its current location and its destination (shared and duplicate items:
  the factory repo, one copy; repo-specific items and verification packs: stay; installed: stays
  installed, declared in the manifest);
- the lines each child repo loses: the moved item itself, and any line in that repo's own
  `AGENTS.md` / `CLAUDE.md` that pointed at it;
- the user-level items to remove once the factory repo holds them;
- the apm manifest changes, from [apm-manifest.md](apm-manifest.md), with any pin conflict settled
  as its own decision;
- the full `AGENTS.md` the factory repo will get, from [agents-md-template.md](agents-md-template.md),
  split into area files past about 20 chosen repos, as [area-pointers.md](area-pointers.md) says.

Done when the user approves the table and the `AGENTS.md` text. Nothing is written before this.

## 4. Apply it

1. **The factory repo.** `git init` (or work in the adopted repo); write `apm.yml` (the targets from
   step 1, the manifest from [apm-manifest.md](apm-manifest.md)) and the agreed `AGENTS.md`;
   `CLAUDE.md` holding only `@AGENTS.md`; moved skills land whole, folder and all, in apm's local
   skill folder; moved docs land under `docs/`; run `apm install`; commit locally.
2. **Each child repo**, one at a time: a new worktree on a new branch (that repo's own naming
   convention from its `AGENTS.md`, else `factory-repo-move`) that deletes the moved items and the
   lines that pointed at them, drops their apm entries and reruns `apm install` when the repo uses
   apm; commit locally on that branch. The repo's current checkout is never touched.
3. **User-level removals.** Only after the factory repo's commit, and only the rows the user
   approved: remove each user-level authored copy. Leave anything a package manager or marketplace
   installed.
4. **Never**: push, create a remote, or open a PR. Print the command to create one:
   `gh repo create <org>/<name> --private`.

Done when the factory repo holds one local commit, every child repo's removal is committed on its
own branch, and no remote was touched.

## 5. Report

- Every plan row's outcome, with the branch and worktree it landed on in each child repo.
- Everything skipped, with the reason (a `.env`-adjacent file never read, a repo-specific item left
  in place, a pin conflict resolved).
- The `gh repo create` command from step 4, for the user to run.
- Nothing is pushed: the user reviews and pushes every branch.
- Rerunning this skill later, from inside the factory repo, refreshes the pointers and moves in
  anything newly shared.
- A product with something to run and no product map: from the factory repo, run
  `/create-verification-map` when installed. It records one map for every child repo the product runs
  from in the factory repo itself, and changes no child.
