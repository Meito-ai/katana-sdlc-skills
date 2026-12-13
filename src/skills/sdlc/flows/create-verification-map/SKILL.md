---
name: create-verification-map
description: "Give a repository its first verification pack: draft it from the code apart from the active checkout, prove it live with verify-change, and install it with its Verification: line only on approval."
disable-model-invocation: true
metadata:
  adapted-from: "https://github.com/cursor/plugins/tree/c49b37a2c0e7bede60a71ad7322e3f12c337a3da/pstack/skills/create-verification-skill"
  adapted-license: "MIT, Lauren Tan; see LICENSE-cursor-plugins"
---

# Create verification map

Give one application repository its first verification pack: a tracked runbook, feature index and one
file per feature, in the shape the [pack contract](../verify-change/pack-contract.md) fixes. The draft
lives on a candidate revision beside the active checkout. Nothing reaches the checkout until the user
approves the draft and its live proof. A pack that was never executed is a draft, not a deliverable.

## Requirements

- **`verify-change`**: its `features-only` mode runs every proof, its pack contract defines the pack,
  and its index checker validates it. Verify it is deployed (`.claude/skills/verify-change/` or
  `.agents/skills/verify-change/`) before step 1; if missing, stop and name `/setup-katana-skills`.
- **git** with worktrees, and **node**.

## Bindings

- `<run>` = `<git-dir>/katana/<branch>/create-verification-map/`
  (`git rev-parse --path-format=absolute --git-dir`), outside the working tree. It holds the candidate
  worktree, every proof report and its evidence, and the draft patch of a closed draft.
- `<pack>`: the repository-relative pack directory settled in step 1.
- `<verify-change dir>`: the deployed `verify-change` skill's directory, beside this one.
- `verification-map` is always the candidate's `<pack>`, passed explicitly. The `Verification:` line
  stays as it is until step 5 applies the approved pack, so no other skill reads the draft.

## 1. Read the repository

Answer from the code first; the user is asked only for what it cannot tell.

- **Current pointer.** Read `Verification:` under `### Implementation` in the katana block of
  `AGENTS.md`, then `CLAUDE.md`. If it names a directory holding a `README.md`, a pack exists: stop and
  say so, since this flow creates a first pack and never overwrites one. If it names a directory with no
  pack, that custom path is `<pack>`. If it is `none`, the repo opted out: say that approval replaces it.
- **Location.** Otherwise `<pack>` is `<knowledge-base>/verification` when the katana block has a
  `Knowledge base:` line, else `docs/verification`.
- **Surfaces.** Find what a user touches: browser UI, CLI or TUI, HTTP or gRPC service, package API.
  A repository can hold several. Read the manifests and their scripts (`package.json`, `Makefile`,
  `pyproject.toml`, `go.mod`, `Cargo.toml`, Dockerfiles and compose files), the entry points (routes,
  commands, servers, exported APIs), the tests (end-to-end specs, fixtures, seed data) and the runbooks
  (README quickstart, docs, CI workflows).
- **Per surface**, every field the contract asks for: prerequisites, launch from isolated data,
  readiness and doctor, seeding, authentication, driving, observation and teardown. Prefer the
  repository's own commands and harnesses (Playwright or Cypress specs, PTY helpers, curl-able routes)
  over a generic recipe.
- **Features.** The top user-facing features per surface, three to five to start, from routes,
  commands, menus and docs, each with what the user does and the observable result that proves it.

Never read `.env` files or other secret files. Record a credential source by name only: an
environment variable, a secret manager key or a local auth profile.

Done when every field has an answer from the code or is marked unresolved.

## 2. Ask only what the code cannot tell

Skip this step when nothing is unresolved. Otherwise ask once, one line per unresolved fact, each
with a recommended answer the user can accept in a word. Typical facts are which surfaces are in
scope in a monorepo, the name of a credential source, and access to an external service. Ask for where
a secret lives, never for its value, and leave out every fact step 1 answered. State `<pack>` and the surfaces in the same message
as settled facts the user may override.

## 3. Draft on a candidate

```bash
node <skill-dir>/scripts/candidate.mjs begin --run <run> --pack <pack>
```

It records the original HEAD and branch, and adds a detached worktree at that HEAD (its path is
`candidate` in the printed JSON). On `blocked: uncommitted changes`, stop and name the files. On
`blocked: a candidate is already open`, read `<run>/candidate.json` and resume: no seal yet, draft
here; sealed but unproved, step 4; proved, step 5. If the user wants a fresh start, discard it first
(step 6).

Write the pack inside the candidate worktree, as the contract says: `README.md` with a
`### Surface: <surface>` section per in-scope surface and the `## Feature Index`, one
`features/<feature-id>.md` per seeded feature, and thin pack-local helper scripts only where the
repository has no tool. Ground every line in what step 1 found; leave no placeholder.

- Launch reaches a usable state from empty, isolated data outside the checkout, migrations and
  seeding included. Ready means usable, not only that a process answers.
- The doctor is one read-only check: process up, right build, port owned by this run, auth valid.
- Cases drive the real user path, not internal setters or test-only endpoints, with stable handles
  (ARIA labels, data attributes, prompt strings, route paths). Each asserts the action, the resulting
  state and its side effects (files written, rows inserted, messages sent).
- Teardown stops only what the run started, never by process name, and keeps the evidence.
- An expectation states what the product should do. A feature whose prerequisite is missing keeps its
  cases and names, under `## Known obstacles`, the missing prerequisite and the route attempted. Keep
  each case as strict as the product's intended behaviour, never weakened to make it pass.
- The pack holds credential source names, never secret values.

Validate the index, fix every finding, then seal the draft:

```bash
node <verify-change dir>/scripts/check-pack-index.mjs <candidate>/<pack>
node <skill-dir>/scripts/candidate.mjs seal --run <run>
```

`seal` commits the pack alone on the candidate and prints its `sha`. On
`blocked: draft escapes the pack`, move the change into the pack or drop it: this flow never edits
product code or tests. A broken startup command becomes a recorded obstacle, not a product fix.

## 4. Prove it

Prove from the candidate worktree, whose HEAD is the sealed SHA. Number the attempt `<n>` by the
`correction` that `seal` printed.

1. **Journeys.** Pick one representative feature per surface: the most central one needing the least
   setup. Run `verify-change` with `mode=features-only`, `features` (those IDs), `verification-map`
   (the candidate's `<pack>`), `output=<run>/proof-<n>-journeys.md` and
   `evidence=<run>/evidence-<n>/journeys/`.
2. **The rest.** When features remain, run `verify-change` with `mode=features-only`, `features`
   (every other indexed ID), `verification-map` (the candidate's `<pack>`),
   `output=<run>/proof-<n>-features.md` and `evidence=<run>/evidence-<n>/features/`.
3. **Check the proof:**

   ```bash
   node <skill-dir>/scripts/candidate.mjs check --run <run> --journeys <run>/proof-<n>-journeys.md \
     [--features <run>/proof-<n>-features.md]
   ```

   It accepts the proof only when both reports stamp the sealed SHA, every surface in the index has a
   journey, a journey has evidence, every indexed feature was exercised, no case failed and every gap
   names its obstacle. It prints the evidence count and each gap.

A `blocked` result from `verify-change` or from `check` is a failed attempt. Diagnose it from the
reports and evidence, correct the draft in the candidate (a launch step, a selector, a prerequisite, a
doctor check), seal again and repeat this step. A case whose observed behaviour contradicts what the
product should do is a suspected product defect: keep the expectation and report it. When the failed
proof is of a seal that printed `remaining: 0`, or `seal` ends `blocked: correction budget exhausted`, the
draft has used its three corrections: go to step 6.

## 5. Show it and ask

Show, in one message:

- the diff: `git -C <candidate> diff --stat <original HEAD> HEAD`, and the full diff on request;
- the proof: each journey and feature case with its result and artifact path, and each gap with its
  missing prerequisite and the route attempted;
- the corrections used, and the pointer line that approval writes: `Verification: <pack>`.

Ask one question: approve, change, or reject. A change request is a correction: make it in the
candidate, seal, and prove again from step 4 within the same budget.

On approval:

```bash
node <skill-dir>/scripts/candidate.mjs apply --run <run>
```

It rechecks that the original HEAD, branch and clean checkout are unchanged and that the candidate
still holds exactly the proved pack. Then it commits the pack and the `Verification:` line on the
original branch. The line goes into every agent instruction file that holds the katana block, or into a
new block in `AGENTS.md` when none does. On `blocked: commit failed`, the checkout is as it was and the
candidate stays proved: report what failed, and run `apply` again once the user has fixed it. On
`blocked: nothing installed`, report each change it names; the checkout is as it was. Offer to discard
and start again from step 3.

## 6. Close without installing

On rejection, an exhausted budget, or a fresh start:

```bash
node <skill-dir>/scripts/candidate.mjs discard --run <run>
```

It saves the whole draft as `<run>/draft.patch` and removes the candidate worktree. The proof reports
and evidence stay in `<run>`. The active pack and the `Verification:` line are untouched.

## 7. Report

- The outcome: installed, with the commit (local, not pushed), or kept as a draft, with the reason.
- `<pack>`, the surfaces covered, the features proved, and each gap with its obstacle.
- Where the diagnostics are: `<run>`, its proof reports, evidence and any `draft.patch`.
- Suspected product defects, with their evidence.
- With the pack installed, `verify-change`, `implement-issue` and the other flows read it through
  the `Verification:` line.
