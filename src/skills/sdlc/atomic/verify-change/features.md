# Ticketless Feature Run (`mode=features-only`)

Exercise selected verification pack features against the running product without ticket criteria
and without running scripted checks or mutation testing.

## 1. Validate bindings, resolve pack, and check the index

Run the deterministic preflight from the repository root (pass `--verification-map <path>` only
when the caller supplied `verification-map`):

```bash
node <skill-dir>/scripts/feature-plan.mjs plan \
  --mode features-only \
  --features <features> \
  --output <output> \
  --evidence <evidence> \
  [--verification-map <verification-map>]
```

If this exits nonzero, report its diagnostics and end immediately with its `blocked: <reason>` line
without writing `output`.

Then run the pack index checker directly on the resolved pack directory:

```bash
node <skill-dir>/scripts/check-pack-index.mjs <pack-dir>
```

If it prints findings and exits nonzero, report the findings and end with `blocked: invalid mode`
without writing `output`.

The plan JSON pins `head` (full commit SHA), `pack` (resolved pack directory), and `features` (each
selected feature's `id`, `surface`, `summary`, `file`, and `cases`). `features=all` selects every
feature in the index; comma-separated IDs select only those features in order.

## 2. Launch, doctor, seed, and drive selected cases

Read `<pack-dir>/README.md` and each selected feature file. For each surface needed by the selected
features:

1. Check per-surface prerequisites (runtimes, tools, named credential sources). Never print, log, or
   write secret values into artifacts or the report.
2. Launch the product from isolated temporary data and profiles outside the checkout (for example
   under `$TMPDIR`), tracking every PID and temporary directory created by this run.
3. Run the surface's read-only doctor check to verify usable state before driving. Repeat the doctor
   check after any failed drive or reset; reuse only a healthy session.
4. Seed isolated data and authenticate through named credential sources per the runbook.

For each selected feature and each of its `cases` in order, produce one `## Evidence` row named
`Feature: <feature-id>/<case-id>`:

- **`gap`**: the surface's doctor check failed, a prerequisite or credential source is missing, or
  no available harness can drive the case. Record the exact obstacle and attempted route in `Where`.
- **`evidence`**: the case ran and every observable assertion held. Save the artifact in
  `<evidence>` outside the checkout (for example `<evidence>/<feature-id>--<case-id>.<ext>`) and
  cite the observed result and artifact path in `Where`.
- **`fail`**: the case ran and observed behavior violated an observable assertion. Save the artifact
  in `<evidence>` and cite the observed mismatch and artifact path in `Where`.

Run per-case cleanup after each case without deleting evidence artifacts.

## 3. Teardown and checkout integrity

Always run teardown when driving ends, whether cases passed, failed, or recorded gaps:

1. Stop only processes started by this run, and delete only temporary data and profiles created by
   this run. Leave pre-existing files and processes untouched.
2. Confirm every artifact cited in `## Evidence` remains readable outside the checkout.
3. Confirm HEAD and working-tree cleanliness before writing the report:

```bash
node <skill-dir>/scripts/feature-plan.mjs confirm \
  --head <pinned-sha> \
  --output <output> \
  --evidence <evidence>
```

If this exits nonzero, end with `blocked: uncommitted changes` without writing or stamping `output`.

## 4. Write the report

Write `output` with the single full `Commit: <pinned-sha>` stamp, `Checks: skipped`,
`Mutation: skipped`, and the three-column `## Evidence` table containing one row per selected case,
then finish with `done: <output>`.
