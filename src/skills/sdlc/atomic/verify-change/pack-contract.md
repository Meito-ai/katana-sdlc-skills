# Verification Pack Contract

A verification pack is a tracked directory in an application repository that gives any independent
verifier a repeatable runbook, a feature index, and one file per verifiable feature.

## Resolution

Resolve the pack directory in this order:

1. An explicit `verification-map` input wins.
2. Otherwise read the `Verification:` line under `### Implementation` in the katana block of
   `AGENTS.md`, then `CLAUDE.md`.
3. If neither is present, or the value is `none`, no pack is configured.

## Directory layout

```text
<pack-dir>/
├── README.md                 # Per-surface runbook and ## Feature Index
├── features/
│   ├── <feature-id>.md       # One file per indexed feature
│   └── ...
└── scripts/                  # Optional thin pack-local helpers (doctor, seed, runner, cleanup)
```

Keep run state, temporary data, temporary profiles, and proof artifacts outside the tracked
checkout (for example under `$TMPDIR` and the caller's `evidence` directory).

## Root runbook (`README.md`)

`README.md` covers every runnable surface in the repository (browser UI, CLI, HTTP or gRPC service,
package API, including multiple surfaces in one repository) and holds the `## Feature Index`.

### Per-surface sections

Under `## Surfaces`, include a `### Surface: <surface>` subsection for each surface specifying:

- **Prerequisites**: required runtimes, browsers, tools, services, and named credential sources
  (environment variable names, secret manager keys, or local auth profiles). Never place secret
  values in the pack, logs, artifacts, or reports.
- **Launch from isolated data**: how to start the surface against an isolated temporary data
  directory, profile, or ephemeral port outside the checkout so it never mutates shared or
  pre-existing state.
- **Readiness and doctor**: a read-only doctor check confirming usable state before driving.
  Repeat the doctor check after a failed drive or reset, and reuse only a healthy session.
- **Seeding**: deterministic creation of isolated test data inside the run's temporary data store.
- **Authentication**: how to authenticate using named credential sources without echoing or storing
  secret values.
- **Driving**: preferred existing tools or harnesses for exercising the surface.
- **Observation**: what proof artifacts to capture (screenshots, HTTP transcripts, CLI output,
  structured responses) inside `<evidence>` outside the checkout.
- **Teardown**: how to stop only processes started by the run and remove only temporary data and
  profiles created by the run, leaving all cited artifacts readable outside the checkout.

### Feature Index (`## Feature Index`)

`README.md` must include a `## Feature Index` section with a four-column Markdown table:

```markdown
## Feature Index

| Feature ID | Surface | Summary | File |
|---|---|---|---|
| orders-export | api | Export filtered orders as CSV with bearer auth | [features/orders-export.md](features/orders-export.md) |
| cli-summary | cli | Print order count summary on stdout | [features/cli-summary.md](features/cli-summary.md) |
```

- **Feature ID**: stable kebab-case identifier (`[a-z0-9][a-z0-9-]*`), unique across the index.
- **Surface**: matches a surface documented in `README.md`.
- **Summary**: concise non-empty description of the feature.
- **File**: relative Markdown link inside the pack directory to the feature's file under `features/`.

Validate the index deterministically before live driving:

```bash
node <skill-dir>/scripts/check-pack-index.mjs <pack-dir>
```

The checker prints one finding per malformed index row, duplicate feature ID, dead link, missing
feature file, or unindexed feature file, and exits nonzero on any finding. When the index and
feature files agree, it prints nothing and exits 0.

## Feature files (`features/<feature-id>.md`)

Each feature file documents one indexed feature with:

- **Surface**: the surface name from the index.
- **Sub-features**: distinct capabilities covered by this feature.
- **Entry points**: routes, CLI commands, endpoints, or exported APIs.
- **Source paths**: owning product source files or directories.
- **Shared dependencies**: shared modules, schemas, auth layers, or services this feature depends on.
- **Preconditions**: required state, seeded records, external services, and named credential sources
  (never secret values).
- **`## Cases`**: one `### <case-id>` subsection per verifiable case (stable kebab-case ID),
  combining with the feature ID as `Feature: <feature-id>/<case-id>` in verification reports. Each
  case specifies:
  - **Driving steps**: concrete steps to exercise the case.
  - **Observable assertions**: exact expected outcomes observable on the running product.
  - **Evidence**: artifact to write under `<evidence>` (for example
    `<evidence>/<feature-id>--<case-id>.<ext>`).
  - **Cleanup**: per-case cleanup of created state without removing cited evidence.
- **`## Known obstacles`**: missing prerequisites, external dependencies, or harness limits that
  prevent driving a case and yield `gap`.
