---
name: create-verification-map
description: "Give an application repository its first verification pack, from a factory repo for one of its child repos or inside the repository itself: draft it from code, prove it with verify-change, record it on approval."
disable-model-invocation: true
metadata:
  adapted-from: "https://github.com/cursor/plugins/tree/c49b37a2c0e7bede60a71ad7322e3f12c337a3da/pstack/skills/create-verification-skill"
  adapted-license: "MIT, Lauren Tan; see LICENSE-cursor-plugins"
---

# Create verification map

Give one application repository its first verification pack: a tracked runbook, feature index and one
file per feature, shaped by the [pack contract](../verify-change/pack-contract.md). Run it from a factory
repo for a child repo, or inside the repository. The pack lives in the
repository it describes, never in a factory repo.

The draft lives on a candidate revision beside every checkout. Nothing is recorded until the user
approves the draft and its live proof. A pack that was never executed is a draft, not a deliverable.

## Requirements

- **`verify-change`**: its `features-only` mode runs every proof, its pack contract defines the pack,
  and its index checker validates it. Verify it is deployed (`.claude/skills/verify-change/` or
  `.agents/skills/verify-change/`) before step 1; if missing, stop and name `/setup-katana-skills`.
- **git** with worktrees, and **node**.

## Bindings

- `<repo>`: the application repository (step 1). `<pack>`: its pack directory (step 2).
- `<run>`: `<git-dir>/katana/<branch>/create-verification-map/` (`git rev-parse --path-format=absolute
  --git-dir`), or the one [factory.md](factory.md) names; outside every working tree. It holds the
  candidate worktree, the proof reports and evidence, and the patch of a closed draft.
- `<verify-change dir>`: the deployed `verify-change` skill's directory.
- `verification-map` is always the candidate's `<pack>`, passed explicitly. The `Verification:` line
  stays as it is until step 6 records the approved pack, so no other skill reads the draft.

## 1. Choose the repository

**From a factory repo** (its `AGENTS.md` has a `<!-- factory-repo:start -->` block), the pack is for
one child repo: follow [factory.md](factory.md). It settles `<repo>`, `<base>` and `<target>`, and adds
its part to steps 4, 6 and 8.

**Inside the application repository**, `<repo>` is this repository and approval records the pack on
its current branch. A monorepo holds one pack for all its surfaces.

## 2. Read the repository

- **Current pointer.** `Verification:` under `### Implementation` in the katana block of `AGENTS.md`,
  then `CLAUDE.md`. A directory holding a `README.md` is an existing pack: stop and say so, since this
  flow never overwrites one. A directory with no pack is `<pack>`. `none` is an opt-out that approval
  replaces: say so.
- **Location.** Otherwise `<pack>` is `<knowledge-base>/verification` when the block has a
  `Knowledge base:` line, else `docs/verification`.
- **Surfaces** a user touches: browser UI, CLI or TUI, HTTP or gRPC service, package API, often several.
  Read the manifests and their scripts (`package.json`, `Makefile`, `pyproject.toml`, `go.mod`,
  `Cargo.toml`, Dockerfiles, compose files), entry points (routes, commands, servers, exported APIs),
  tests (end-to-end specs, fixtures, seed data) and runbooks (README, docs, CI workflows).
- **Per surface**, every contract field: prerequisites, launch from isolated data, readiness and
  doctor, seeding, authentication, driving, observation, teardown. Prefer the repository's own commands
  and harnesses (Playwright specs, PTY helpers, curl-able routes) to a generic recipe.
- **Features**: up to five per surface to start, from routes, commands, menus and docs, each with
  what the user does and the observable result that proves it.

Leave `.env` and other secret files unread. Record a credential source by name only.

Done when every field has an answer from the code or is marked unresolved.

## 3. Ask only what the code cannot tell

With nothing unresolved, skip this step. Otherwise ask once, one line per unresolved fact, each with
a recommended answer: which surfaces are in scope, the name of a credential source, access to an
external service. Ask where a secret lives, never its value. In the same message, state `<repo>`,
`<pack>` and the surfaces as settled facts the user may override. When the answers leave no surface
able to launch here, no journey can succeed: say so, discard any open candidate (step 7), stop.

## 4. Draft on a candidate

```bash
node <skill-dir>/scripts/candidate.mjs begin --run <run> --pack <pack> --repo <repo>
```

A factory run adds the flags [factory.md](factory.md) gives. `begin` adds a detached worktree at the
revision the draft derives from (`candidate` in its JSON). On
`blocked: uncommitted changes`, stop and name the files. On `blocked: a candidate is already open`,
resume from `<run>/candidate.json`: unsealed, draft here; sealed, step 5; proved, step 6. For a fresh
start, discard it first (step 7).

Write the pack in the candidate, as the contract says: `README.md` with a `### Surface: <surface>`
section per in-scope surface and the `## Feature Index`, one `features/<feature-id>.md` per feature,
and thin pack-local helper scripts only where the repository has no tool. Ground every line in step 2;
leave no placeholder.

- Launch reaches a usable state from empty, isolated data outside the checkout, migrations and seeding
  included. Ready means usable, not only that a process answers.
- The doctor is one read-only check of what applies: process up, right build, own port, auth valid.
- Cases drive the real user path, not internal setters or test-only endpoints, with stable handles
  (ARIA labels, data attributes, prompt strings, route paths). Each asserts the action, the resulting
  state and its side effects (files written, rows inserted, messages sent).
- Teardown stops only what the run started, never by process name, and keeps the evidence.
- An expectation states what the product should do. A feature with a missing prerequisite keeps its
  cases and names, under `## Known obstacles`, the prerequisite and the route attempted. Keep each case
  as strict as the intended behaviour, never weakened to pass.

Validate the index, fix every finding, then seal the draft:

```bash
node <verify-change dir>/scripts/check-pack-index.mjs <candidate>/<pack>
node <skill-dir>/scripts/candidate.mjs seal --run <run>
```

`seal` commits the pack alone on the candidate and prints its `sha`. On
`blocked: draft escapes the pack`, move the change into the pack or drop it: product code and tests stay
as they are. A broken startup command becomes a recorded obstacle, not a product fix.

## 5. Prove it

Prove from the candidate, whose HEAD is the sealed SHA. `<n>` is the `correction` `seal` printed.

1. **Journeys.** One representative feature per surface: the most central one needing the least setup,
   whose cases launch the surface, pass its doctor and drive it. A case showing only that the product
   fails to start is never a journey: an unlaunchable surface has no successful journey. Run `verify-change` with `mode=features-only`, `features` (those IDs), `verification-map` (the
   candidate's `<pack>`), `output=<run>/proof-<n>-journeys.md` and `evidence=<run>/evidence-<n>/journeys/`.
2. **The rest.** When features remain, run `verify-change` with `mode=features-only`, `features` (every
   other indexed ID), `verification-map` (the candidate's `<pack>`), `output=<run>/proof-<n>-features.md`
   and `evidence=<run>/evidence-<n>/features/`.
3. **Check the proof:**

   ```bash
   node <skill-dir>/scripts/candidate.mjs check --run <run> --journeys <run>/proof-<n>-journeys.md \
     [--features <run>/proof-<n>-features.md]
   ```

   It accepts the proof only when both reports stamp the sealed SHA, every indexed surface has a
   journey, a journey has evidence, every indexed feature was exercised, no case failed and every gap
   names its obstacle.

A `blocked` result from `verify-change` or `check` is a failed attempt. Diagnose it from the reports and
evidence, correct the draft (a launch step, a selector, a prerequisite, a doctor check), seal again and
repeat this step. A case contradicting what the product should do is a suspected product defect: keep
the expectation and report it. A failed proof of a seal that printed `remaining: 0`, or
`blocked: correction budget exhausted`, ends the corrections: go to step 7.

## 6. Show it and ask

Show, in one message:

- `<repo>` and the branch approval records the pack on;
- the diff: `git -C <candidate> diff --stat <originalHead> HEAD` (from `<run>/candidate.json`), and the
  full diff on request;
- each journey and feature case with its result and artifact path, and each gap with its missing
  prerequisite and the route attempted;
- the corrections used, and the line approval writes: `Verification: <pack>`.

Ask one question: approve, change, or reject. A change is a correction: make it, seal, and prove again
from step 5 within the same budget. On approval:

```bash
node <skill-dir>/scripts/candidate.mjs apply --run <run>
```

It rechecks that the original HEAD, branch and clean checkout are unchanged and that the candidate still
holds exactly the proved pack, then commits the pack and the `Verification:` line on that branch. A
factory run records them as [factory.md](factory.md) says. The line goes into every agent instruction
file holding the katana block, else into a new block in `AGENTS.md`. On `blocked: commit failed`,
nothing was recorded and the candidate stays proved: report the failure and run `apply` again once the
user has fixed it. On `blocked: nothing installed`, report each change it names, and offer to discard
and start again from step 4.

## 7. Close without installing

On rejection, an exhausted budget, no launchable surface, or a fresh start:

```bash
node <skill-dir>/scripts/candidate.mjs discard --run <run>
```

It saves the draft as `<run>/draft.patch` and removes the candidate worktree. Reports and evidence stay
in `<run>`; a later `begin` moves them to `closed-<n>/`. The active pack and `Verification:` line are
untouched.

## 8. Report

- The outcome: recorded, with the commit (local, not pushed), or kept as a draft, with the reason.
- `<repo>`, `<pack>`, the surfaces covered, the features proved, and each gap with its obstacle.
- `<run>`: proof reports, evidence, any `draft.patch`, earlier runs.
- Suspected product defects.
- Where the pack is recorded, `verify-change` and the flows find it through the `Verification:` line.
