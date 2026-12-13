# Evidence

If combined mode's Step 2 tooling already left changes, skip this file (do not run
`feature-plan.mjs` or launch the product) and record a `gap` row for each applicable criterion per
Step 3 of [SKILL.md](SKILL.md).

Otherwise, for each criterion decide whether a person can observe it in the running product
(including a CLI's output). Internal-only criteria get `not user-visible`; exercise every other
criterion as follows.

## 1. Resolve pack, affected journeys, and recheck plan

Run the deterministic planner from the repository root (pass optional flags only when supplied):

```bash
node <skill-dir>/scripts/feature-plan.mjs plan \
  --mode <combined|e2e-only> \
  --output <output> \
  --evidence <evidence> \
  [--base <base>] \
  [--verification-map <verification-map>] \
  [--previous-evidence <previous-evidence>]
```

If this exits nonzero, report its diagnostics and end immediately with its `blocked: <reason>` line
without writing `output`.

Route on `pack.status` in the plan JSON:

- **`none`** (no pack configured, or set to `none`): skip pack steps and use [Fallback driving](#4-fallback-driving)
  so the report keeps the exact no-pack format.
- **`unreadable`** (a pack was configured but cannot be read or failed index checks): add a `gap`
  row in `## Evidence` naming the missing pack coverage (`| Verification map | gap | Pack at <configured> unreadable (<reason>); regression coverage skipped; criteria exercised via fallback · commit <head> |`),
  then exercise every user-visible criterion with [Fallback driving](#4-fallback-driving).
- **`ready`**: record `Verification pack: <pack-dir>` (using `plan.pack.path`) and
  `Base SHA: <baseSha>` under `## Evidence` above the table (keeping one `Commit:` stamp and no
  separate features table), then follow [Pack-backed evidence](#2-pack-backed-evidence).

## 2. Pack-backed evidence

Read `<pack.path>/README.md` and the feature files needed for the criteria and `plan.affected`:

1. **Launch and doctor**: check per-surface prerequisites, launch each required surface from
   isolated temporary data outside the checkout, run its read-only doctor check (repeat after any
   failed drive or reset; reuse only a healthy session), seed isolated data, and authenticate
   through named credential sources. Keep secret values out of logs, artifacts, and reports.
2. **User-visible criteria**: drive each user-visible criterion through its matching feature case in
   the pack. Name the row `AC<n> (R<m>)` when a requirement ID applies (else `AC<n>`), and record
   `<feature-id>/<case-id> · <observed outcome> · \`<artifact>\` · commit <head>` in `Where` (or
   `<feature-id>/<case-id> · <gap reason and attempted route> · commit <head>` on `gap`). Where no
   pack case matches a user-visible criterion, use [Fallback driving](#4-fallback-driving) and note
   `fallback` plus the observed outcome, artifact or gap reason, and `commit <head>` in `Where`.
3. **Affected regression journeys**: drive every case of every feature in `plan.affected` (features
   whose entry points, source paths, shared dependencies, or feature file the diff from `baseSha` to
   `HEAD` touched), plus any feature in `plan.features` whose non-path entry point (such as an HTTP
   or UI route or exported symbol) or conceptual shared dependency the diff touches. Add each case
   as a row named `Feature: <feature-id>/<case-id>` (with no AC ID) in the same `## Evidence` table,
   with `<selection reason> · <observed outcome> · \`<artifact>\` · commit <head>` in `Where` (or
   `<selection reason> · <gap reason> · commit <head>` on `gap`). A shared artifact may support both
   a criterion row and a regression row when it demonstrates each assertion.
4. **Teardown**: always stop only processes started by this run, remove only temporary data and
   profiles created by this run, and confirm every cited artifact remains readable outside the
   checkout.

## 3. Invariant-derived criteria

Where a criterion derives from a design invariant (such as a formal-model invariant):

- Cite the property tests or scripted results that check the implementation in `Where` (for an
  internal-only invariant, record `not user-visible` citing the passing property test command; for
  an invariant with user-visible consequences, exercise it and cite both the property test or
  scripted result and the runtime artifact).
- A bounded model result alone supplies no `evidence`. If only a bounded model passed with no
  property test, scripted check, or runtime observation, record `gap` stating that the bounded model
  result alone is insufficient.

## 4. Fallback driving

1. Drive the running product with browser or computer use where the criterion applies to that
   interface and the tools can reach it. If unavailable or unsuitable, use the configured `E2E:`
   command or an equivalent scripted E2E run covering the same behavior.
2. Record `evidence` when the criterion held, or `fail` when the observed behavior failed the
   criterion. Save an artifact as `<evidence>/<criterion id>.<ext>` (or
   `<evidence>/<feature-id>--<case-id>.<ext>` for mapped cases), and name it and the observed result
   in `Where`. A harness error, failed doctor check, missing prerequisite or credential, unstartable
   app, inaccessible dependency, or script that never exercises the criterion yields `gap`; name the
   exact obstacle. A nonzero exit only proves `fail` when its output demonstrates an assertion
   mismatch. If a script covers several criteria, cite the relevant output for each.

## 5. Recheck (`previous-evidence`)

Use `plan.recheck` from Step 1 to decide what to rerun:

- Rerun every prior `fail` and `gap`, every newly selected regression case, and every case whose
  expectation, recipe or runbook, dependencies, relevant code, environment, or cited artifact
  changed or cannot be confirmed (including unreadable prior reports, missing history, or stale or
  missing commit stamps).
- Carry forward a passing result only when `plan.recheck` marks it `carry-forward` and the criterion
  wording and test environment still apply. Cite the original commit SHA, the readable artifact path,
  and why the pass still applies in `Where`.

## 6. Checkout integrity

Before writing the final report, confirm HEAD and working-tree cleanliness:

```bash
node <skill-dir>/scripts/feature-plan.mjs confirm \
  --head <pinned-sha> \
  --output <output> \
  --evidence <evidence>
```

If this exits nonzero, end with `blocked: uncommitted changes` without writing or stamping `output`.
Finish the report in this round with a row for every criterion (and every affected regression case
when a pack resolved). Escape literal pipes in cells as `\|`.
