# Evidence

For each criterion decide whether a person can observe it in the running product
(including a CLI's output). Internal-only criteria get `not user-visible`; exercise every other
criterion as follows.

## 1. Resolve pack, affected journeys, and recheck plan

Run the deterministic planner from the repository root (pass optional flags only when supplied):

```bash
node <skill-dir>/scripts/feature-plan.mjs plan \
  --mode e2e-only \
  --output <output> \
  --evidence <evidence> \
  [--base <base>] \
  [--verification-map <verification-map>] \
  [--approvals <approvals>]... \
  [--previous-evidence <previous-evidence>]
```

The plan pins `head` and `baseSha` and reads the map at both: `pack` is HEAD's map, `baseMap` the
map resolved at the base (`git show <baseSha>:<baseMap.path>/<file>` reads its files), and
`mapComparison` compares them by feature and case ID.

If this exits nonzero, report its diagnostics and end immediately with its `blocked: <reason>` line
without writing `output`.

Route on `pack.status` in the plan JSON:

- **`none`** (no pack configured, or set to `none`): when `baseMap.status` is `ready` (the change
  disabled the pointer), follow [Pack-backed evidence](#2-pack-backed-evidence) with the base map.
  When it is `unreadable`, add the `Verification map baseline` gap row below, then use fallback.
  Otherwise skip pack steps and use [Fallback driving](#5-fallback-driving) so the report keeps
  the exact no-pack format.
- **`unreadable`** (a pack was configured but cannot be read or failed index checks): add a `gap`
  row in `## Evidence` naming the missing pack coverage (`| Verification map | gap | Pack at <configured> unreadable (<reason>); regression coverage skipped; criteria exercised via fallback · commit <head> |`),
  then exercise every user-visible criterion with [Fallback driving](#5-fallback-driving). When
  `baseMap.status` is `ready`, also drive `plan.affected` from the base map.
- **`ready`**: follow [Pack-backed evidence](#2-pack-backed-evidence).

Whenever a map is driven, record these lines under `## Evidence` above the table, keeping one
`Commit:` stamp and no separate features table: `Verification pack: <plan.pack.path or base map
path>`, `Base SHA: <baseSha>`, `Map baseline: compared`, `Map baseline: none (<reason>)` or
`Map baseline: gap (<reason>)`, and one `Map change: <kind> <feature>[/<case>][ (<from> -> <to>)]`
line per `mapComparison.changes` entry, or `Map change: none`. A `gap` baseline also gets the row
`| Verification map baseline | gap | <reason>; expectations not compared with base · commit <head> |`.

## 2. Pack-backed evidence

Read `<pack.path>/README.md` and the feature files needed for the criteria and `plan.affected`:

1. **Launch and doctor**: check per-surface prerequisites, launch each required surface from
   isolated temporary data outside the checkout, run its read-only doctor check (repeat after any
   failed drive or reset; reuse only a healthy session), seed isolated data, and authenticate
   through named credential sources. Keep secret values out of logs, artifacts, and reports.
2. **User-visible criteria**: drive each user-visible criterion through its matching feature case in
   the pack. Name the row `AC<n> (R<m>)` when a requirement ID applies (else `AC<n>`), and record
   `<feature-id>/<case-id> · <observed outcome> · \`<artifact>\` · commit <head>` in `Where` (citing
   the exact `<feature-id>/<case-id>` and the full literal artifact path, never abbreviated with `...`;
   or `<feature-id>/<case-id> · <gap reason and attempted route> · commit <head>` on `gap`). Where no
   pack case matches a user-visible criterion, use [Fallback driving](#5-fallback-driving) and note
   `fallback` plus the observed outcome, literal artifact path or gap reason, and `commit <head>` in `Where`.
3. **Affected regression journeys**: drive every case of every feature in `plan.affected` (selected
   from both maps by touched entry points, source paths, shared dependencies or feature files, by a
   changed expectation, or by a `plan.widened` entry), plus any feature in either map whose non-path
   entry point (such as an HTTP or UI route or exported symbol) or conceptual shared dependency the
   diff touches. Where that impact is uncertain, widen to the feature's surface or the full map
   and record why in each added row. Check each case's expectation by
   [Independent expectations](#3-independent-expectations). Add each case
   as a row named `Feature: <feature-id>/<case-id>` (with no AC ID) in the same `## Evidence` table,
   with `<selection reason> · <observed outcome> · \`<artifact>\` · commit <head>` in `Where` (or
   `<selection reason> · <gap reason> · commit <head>` on `gap`). The selection reason names what
   selected the feature, by path or name: the touched file (`src/seed.mjs changed`), entry point,
   dependency, changed expectation or widening; a category such as `shared seed changed` alone does
   not say which. A shared artifact may support both
   a criterion row and a regression row when it demonstrates each assertion.
4. **Teardown**: always stop only processes started by this run, remove only temporary data and
   profiles created by this run, and confirm every cited artifact remains readable outside the
   checkout.

## 3. Independent expectations

A HEAD map may not weaken its own checks. Each `mapComparison.changes` entry with
`requiresAuthorization: true` (removed feature or case, changed assertion, disabled or unreadable
map) is authorized only by an approved source that explicitly allows that change: a `criteria`
item, or a requirement or recorded decision in `approvals`. Source changes and the HEAD map
never authorize. For each affected case:

- **Unchanged, or a change with `requiresAuthorization: false`**: verify HEAD's case.
- **Authorized**: verify HEAD's expectation and cite the source in `Where`
  (`expectation changed, authorized by <AC or R id, or decision>`).
- **Not authorized**, including when a source only concerns the same area ("tidy the responses")
  without naming this change: verify the base expectation (`change.base`), driving it with HEAD's steps
  where they still reach the case, else the base steps. Record `fail` when the product violates
  it, and write `base expectation retained: <kind> not authorized` in `Where`.
- **Undetermined** (a source names this change but its wording admits both readings, sources
  conflict, or neither version's steps can drive the base expectation): record `gap` carrying both versions
  (`authorization undetermined · base: <assertions> · HEAD: <assertions>`).

A criterion row still follows its criterion; the regression row for the same case follows this rule.

## 4. Invariant-derived criteria

Where a criterion derives from a design invariant (such as a formal-model invariant):

- Cite the property tests or scripted results that check the implementation in `Where` (for an
  internal-only invariant, record `not user-visible` citing the passing property test command; for
  an invariant with user-visible consequences, exercise it and cite both the property test or
  scripted result and the runtime artifact).
- A bounded model result alone supplies no `evidence`. If only a bounded model passed with no
  property test, scripted check, or runtime observation, record `gap` stating that the bounded model
  result alone is insufficient.

## 5. Fallback driving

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

## 6. Recheck (`previous-evidence`)

Use `plan.recheck` from Step 1 to decide what to rerun:

- Rerun every prior `fail` and `gap`, every newly selected regression case, and every case whose
  expectation, runbook, dependencies, code, environment or cited artifact changed or cannot be
  confirmed.
- Carry forward a passing result only when `plan.recheck` marks it `carry-forward` and the criterion
  wording and test environment still apply. Cite the original commit SHA, the readable artifact path,
  and why the pass still applies in `Where`.

## 7. Checkout integrity

Before the report, whatever the cases showed (a `fail` included), confirm HEAD and a clean working tree:

```bash
node <skill-dir>/scripts/feature-plan.mjs confirm \
  --head <pinned-sha> \
  --output <output> \
  --evidence <evidence>
```

If this exits nonzero, end with `blocked: uncommitted changes` without writing or stamping `output`.
Finish the report in this round with a row for every criterion (and every affected regression case
when a pack resolved).
