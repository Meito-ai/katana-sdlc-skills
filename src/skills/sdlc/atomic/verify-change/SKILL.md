---
name: verify-change
description: "Verify a committed change through one call: checks and mutation, end-to-end evidence, or selected verification pack features, delegated to check-change and verify-behavior. Use when an existing caller needs a commit-stamped verification report."
---

# Verify Change

The single entry point existing callers use. It keeps its modes, inputs, results and report, and runs
each through the skill that owns the work: `check-change` for scripted checks, mutation testing and
build-time evals; `verify-behavior` for runtime evidence, map journeys, integrated handoffs and feature
runs. New callers call those two directly.

## Requirements

- **`check-change`** and **`verify-behavior`**, deployed beside this skill. When either is missing,
  end `blocked: missing <skill>`.

## Caller mapping

| Existing call | Owner, and the bindings it sets |
|---|---|
| `combined`, no `evidence` | `check-change` with the same `base`, `checks`, `mutation`, `checks-report`, `checkout`, `repo`, `output` |
| `combined` with `evidence` | `check-change` (as above, `output` a fresh file under `$TMPDIR`, outside every port), then `verify-behavior` with `checks-report` set to it |
| `e2e-only` | `verify-behavior` with `checks-report` as passed, else `none` |
| `e2e-only` with `handoff` | `verify-behavior` with `handoff` and `participants` |
| `features-only` | `verify-behavior` with `features` (and `participants`) |

For new callers, build-time evals in the implementer's step are `check-change` with `criteria` and
`evidence`; the independent verifier's step is `verify-behavior` with `criteria`, `approvals` and `check-change`'s report.

## Inputs

- **`mode`** (optional): `combined` (default) runs scripted checks and configured mutation testing,
  and collects E2E evidence when requested. `e2e-only` runs only E2E and requires `evidence` and
  `criteria`. `features-only` runs selected verification pack features against the running product
  without `criteria`, scripted checks, or mutation testing; it requires a readable pack, nonempty
  `features`, `output`, and `evidence`.
- **`criteria`** (optional; required with `evidence` in `combined` and `e2e-only`, forbidden in
  `features-only`): inline text or file path with one criterion per list item, each starting with
  its ID (e.g. `AC1` or `AC1 (R10)`).
- **`verification-map`** (optional): the pack directory, as `verify-behavior` takes it.
- **`approvals`** (optional; forbidden in `features-only`): approved sources, as `verify-behavior` takes them.
- **`features`** (optional; nonempty in `features-only`, forbidden elsewhere): feature IDs or `all`.
- **`base`** (optional): the base ref both owners take.
- **`checks-report`** (optional; forbidden in `features-only`): a previous scripted report.
- **`previous-evidence`** (optional; requires `evidence`, forbidden in `features-only`): a prior E2E report.
- **`handoff`** (optional; `e2e-only` only, without `base`): a build handoff's path.
- **`participants`** (optional; `features-only`, or with `handoff`): one `<name>@<revision>: <path>` line per repo.
- **`checkout`**, **`repo`**, **`checks`**, **`mutation`** (optional): the worktree, the `Repo:` name and
  the commands, as `check-change` takes them.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): caller-chosen report path.
- **`evidence`** (optional; required in `e2e-only`, and in `features-only` per its mode rules):
  caller-chosen directory enabling E2E or feature-pack evidence collection.

Writes its ports only on `done`, overwriting any file there and no other file; the owning skills
write through them. A `$TMPDIR` checks report is removed before returning.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>` with the report, including any failures or gaps.
- `decision needed`: none. The mode, criteria, feature selection, and repo commands determine the run.
- `blocked`: `blocked: <reason>`: `missing <input>`, `missing check-change` or
  `missing verify-behavior`; `output overwrites <input>`; `invalid mode` (mode unknown,
  `previous-evidence` without `evidence`, `features` outside `features-only`, `features-only` missing
  `evidence`, a readable valid pack or a nonempty `features`, or given `criteria`, `approvals`,
  `checks-report` or `previous-evidence`, `participants` outside
  `features-only` without `handoff`, or `handoff` outside `e2e-only` or with `base`); or the owning
  skill's own `blocked` line, unchanged.

## Steps

### 1. Check the call

Check the mode rules above first, then required bindings and port collisions. Confirm both owning
skills are deployed.

### 2. Delegate

Run the owner the [caller mapping](#caller-mapping) names. `check-change` gets only the bindings its
row lists, never the caller's `evidence` or `criteria`; `verify-behavior` gets every caller binding it
declares (`output`, `evidence`, `criteria` and the rest), plus the bindings its row sets. For
`combined` with `evidence`: when `check-change`'s report records `Checks left changes` other than
`none`, copy it to `output` with `Evidence: <evidence>` and a `gap` row for each criterion (the
committed version could not be exercised) instead of running `verify-behavior`.

### 3. Return

Remove any `$TMPDIR` checks report. End `done: <output>` once the report is at `output`, or with the
owner's `blocked: <reason>` unchanged.
