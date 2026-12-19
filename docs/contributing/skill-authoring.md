# Authoring skills

Read this before adding, moving or editing a skill under `src/skills/`, or a test that checks a skill's contract. [AGENTS.md](../../AGENTS.md) holds the rules every session needs, and [testing.md](testing.md) states how to choose and review tests.

## Layout

Authored skills live at **`src/skills/<name>/SKILL.md`**. Nesting under a category directory is
allowed (`src/skills/<category>/<name>/SKILL.md`). A skill needs no `apm.yml` of its own — apm
synthesises the metadata — unless it declares upstream dependencies (see [apm.md](apm.md#upstream-dependencies--load-bearing)).

Consumers install each skill **by its subpath** at a tag (a marketplace entry names that subpath),
which is what allows the source to live in an obvious place rather than in apm's own `.apm/skills/`.
The tradeoff is one install per skill instead of one for the whole repo: a repo-root reference only
auto-discovers `.apm/skills/<name>/` once `apm.yml` carries a dependencies key, and this repo's does.

**Every skill needs a self-reference** under `devDependencies` in the root `apm.yml`:

```yaml
devDependencies:
  apm:
    - ./src/skills/sdlc/utilities/branch-shutdown
```

Without it the skill still publishes to consumers, but `apm install` does **not** deploy it into this
repo's `.claude/skills/` — so you cannot use or test your own skill while writing it, and nothing
tells you why.

The self-reference also puts a hash of **every file** of the skill into `apm.lock.yaml`. After editing
anything under `src/skills/`, run `apm install` and commit the lockfile change with it; otherwise CI's
`apm install --frozen` rewrites the lockfile and fails on the dirty tree.

`scripts/validate-skills.js` fails CI on a missing or stale self-reference, on a frontmatter `name:`
that does not match its directory, on non-ASCII frontmatter, on an SDLC skill outside
`sdlc/{flows,atomic,adapters,utilities}/`, on a missing `description:` or one over 35 words / 1,024 chars,
on a `SKILL.md` body over 1,500 words, on an active-path total (`SKILL.md` body + top-level `.md`
siblings + largest `.md` file per subdirectory) over 4,500 words for SDLC skills (7,000 for non-SDLC
skills; `implement-issue` alone has an approved 4,600 in `ACTIVE_PATH_OVERRIDES`), and on any sibling `.md` file or `.md`-holding subdirectory not disclosed from `SKILL.md`.
Use sibling files only for genuine branch-only disclosure (templates, adapters, rare branches), not to
hide core steps behind an unbounded overflow file. Run it locally with `npm run validate-skills`.

## Scripts shipped inside a skill

apm deploys a skill's whole directory, so its scripts run inside the **consumer's** tree (verified:
including repos with no `package.json` at all). Two rules follow:

- **Node scripts in a skill are `.mjs` and dependency-free.** A `.js` file's module type comes from the
  nearest `package.json` — the consumer's, not ours — so an ESM `.js` breaks in a CommonJS repo. The
  repo's own tooling under `scripts/` stays `.js`.
- **Specs live in `test/<skill>/`, never in the skill directory**, or they ship to every consumer.
  `npm test` runs them and CI runs `npm test`.

## Why the spec flows carry a copy of `moves.md`

`bug-intake`, `build-up-spec` and `slice-spec` each ship the same `moves.md`: which katana state a
flow moves an item to after labelling it, and what it reports. The rule is the flows' own, not the
tracker's, so it stays out of `issue-tracker`, whose **Move an item** only moves; and each flow is
installed alone, so no shared katana file can reach all three. `test/skills/copies-and-licenses.spec.js`
keeps the copies identical: edit one, copy it to the other two.

`triage-tech-design` and `build-issue` each ship the same `significance.md`: the rubric that tells an
architecturally significant decision from a routine one. Triage applies it before design, and the build
applies it to a seam or choice the design left out, so both must judge alike. Each is installed on its
own, so no shared katana file can reach both; the same spec keeps the two copies identical.

`bug-intake` and `build-up-spec` also each ship the same `restate.md`: how a flow restates its input as
an idea or a bug, and hands a request of the other kind to the other flow. It was the `restate-input`
skill, whose only callers were these two flows; folded in, it costs no skill description in every
session and no file hand-off. The same spec keeps the two copies identical.

`draft-design` and `triage-tech-design` each ship the same `lifecycle.md`: the nine-row durable-artifact
lifecycle check. Triage applies the rows to find open design questions and `draft-design` emits the
`## Artifact lifecycle` table; each is installed on its own, and the same spec keeps both copies
identical.

`verify-behavior`, `build-issue` and `maintain-verification-map` each ship the same `pack-contract.md`
and `scripts/check-pack-index.mjs`: the verification pack's layout and its deterministic index checker.
The verifier reads and drives the pack, the build writes feature files and index rows into it, and the
audit repairs it, so all three must agree on one shape. Each is installed on its own, and the same spec
keeps the copies identical: edit the contract or checker in one, copy it to the other two.
`create-verification-map` carries no copy: it requires `verify-behavior`, so it links that skill's
contract and runs its checker in place. `maintain-verification-map` keeps its copy because its own
`audit-plan.mjs` imports the checker's parser.

`check-change` and `verify-behavior` each ship the same `verification-report.md`: the one report format
both write and every reader (the handoff script, routing, `review-change`, `open-pr`) parses. The
implementer's checks and the verifier's evidence must land in one shape, and each skill is installed on
its own; the same spec keeps the two copies identical. `verify-change` keeps no copy: it delegates to both.

`setup-factory-repo`, `clone-code-repos`, `setup-katana-skills` and `resolve-workspace` each ship the same
`scripts/inventory.mjs`: the team-folder scan and the factory repo's `## Other Repos` reader, in both
layouts. `setup-factory-repo` writes the registry from the scan, `clone-code-repos` clones what it lists,
`setup-katana-skills` lists the linked repos in step 1, before anything is installed, and
`resolve-workspace` maps them on every run. The first two are installed user-wide and the others per
repo, so no one copy can reach the rest. The same spec keeps all four identical: edit one, copy it to
the other three.

## Adding a skill

```bash
mkdir -p src/skills/<category>/<name>
$EDITOR src/skills/<category>/<name>/SKILL.md   # frontmatter `name:` MUST equal <name>, ASCII only
$EDITOR apm.yml                                 # add: - ./src/skills/<category>/<name>
npm run validate-skills
apm install                                     # deploys it locally so you can use it
node scripts/sync-apm-version.js                # adds it to .claude-plugin/marketplace.json
$EDITOR README.md                               # catalog and any affected examples
$EDITOR docs/atomic-skills.md                    # atomic contracts only
$EDITOR docs/diagrams/workflows.json             # SDLC map and affected views
npm run readme:stamp                            # only after reviewing each affected entry
npm run docs:refresh
npm run changeset                               # describe the change for the changelog
```

If the new skill delegates to an upstream skill, declare it under `dependencies:` in an `apm.yml`
in the skill's own directory (`name`, `version` equal to `package.json`, `description`, `license`)
**and** say so in the skill's own `SKILL.md`. (The self-reference above always stays in the root
`devDependencies:` — it exists only so the skill loads locally.) If it calls another katana skill,
say so in its `SKILL.md` and in `setup-katana-skills`, never in its `apm.yml` (see the traps in [apm.md](apm.md#upstream-dependencies--load-bearing)).

A skill adapted from another one credits it in frontmatter `metadata` (`adapted-from`, the source's URL;
`adapted-license`, the licence and the `LICENSE-*` file beside the skill), and the `LICENSE-*` file opens
with what was adapted. The body leaves credits out: the agent reads it on every run. The body states the
behaviour it wants. A "never" is kept for a hard guardrail only, paired with what to do instead.

## SDLC skill taxonomy and headless contract

Skills under `src/skills/sdlc/` are filed by role. The folder states the kind, so a skill carries no
kind metadata:

- **`src/skills/sdlc/atomic/<name>`** — headless, tracker-blind single-step capabilities that run
  unattended in an orchestrator or inside a local flow. A skill lives in `atomic/` only when it meets
  the headless contract below; `npm test` enforces it.
- **`src/skills/sdlc/flows/<name>`** — multi-step interactive flows that combine atomic skills with
  human gates and loops.
- **`src/skills/sdlc/adapters/<name>`** — shared external-system adapter libraries (`issue-tracker`).
- **`src/skills/sdlc/utilities/<name>`** — standalone local git utilities (`bare-clone-workflow`,
  `branch-shutdown`) with no atomic composition.

### Invocation policy (`disable-model-invocation`)

- **Atomic skills remain model-invoked (omit `disable-model-invocation`).** Audited against Claude Code:
  setting `disable-model-invocation: true` blocks the model from invoking a skill via the `Skill` tool
  and instructs it not to replicate the workflow by other means, which breaks higher-order flows that
  call atomic helpers. Both standalone atomic skills (`review-change`, `verify-behavior`, `visual-pr`,
  `wsjf`, `outcome-framing`) and flow/orchestrator helpers therefore stay model-invoked, alongside the
  tracker adapter (`issue-tracker`) and local git utilities (`bare-clone-workflow`, `branch-shutdown`).
- **User-invoked entry points** that must never auto-trigger on casual conversation (`intake`,
  `build-up-spec`, `tech-design`, `bug-intake`, `create-verification-map`, `setup-katana-skills`,
  `setup-factory-repo`, `clone-code-repos`, `paas-pulumi-infra-setup`) keep `disable-model-invocation: true`.

### Headless contract (`sdlc/atomic/`)

An atomic (headless) skill:

- **Takes every input explicitly**, in an `## Inputs` section: one list item per input, each marked
  **required** or **optional**. Short-text inputs (`readiness`, `blockers`, `decisions`, `expected`,
  `criteria`) accept either inline text or a file path rather than forcing callers to create one-line
  temp files or empty placeholders. Large or multi-file inputs arrive as a path or list of paths. It
  never infers a missing required input, never asks for it, and ends `blocked: missing <input>`.
- **Returns inline by default, with an optional `output` path.** In `## Outputs`, short-text headless
  skills return structured text inline by default and accept an optional `output` path when a caller
  wants the result written to disk.
- **Requires a file or directory port only when earned by the 4-condition rule.** Declare a **required**
  file or directory port in `## Outputs` only when at least one of these four conditions holds:
  1. **Binary or multi-file external-tool outputs** (e.g., `verify-behavior` E2E `evidence/` directory,
     formal `model/` files and checker outputs).
  2. **Script-enforced state machines or CLI file handoffs** (e.g., `review-change` / `address-findings`
     tamper-checked ledgers, `check-change` commit-stamped report, `open-pr` / `visual-pr` PR body).
  3. **Cross-session resume or parallel multi-agent fan-out** (e.g., review round ledgers and reviewed
     commit SHAs surviving session restarts, shared exploration notes across parallel workers).
  4. **Oversized payloads** that would bloat chat context or shell arguments (e.g., full epic PRDs,
     multi-item WSJF reference JSON arrays).
- **Scopes port-safety rules to port-declaring skills.** When a skill declares any **required** file or
  directory port, its main port is named `output`, every port is marked **required** or **optional**, it
  writes its ports only on `done` (or its one declared `blocked` exception, such as `open-pr`),
  overwriting any file there and no other file, and it ends `blocked: output overwrites <input>` when a
  port path matches an input path. Inline-returning skills (no required ports, with or without an
  optional `output` path) do not need mandatory port-overwrite or verbatim port-write boilerplate. A
  skill leaves no scratch file: data between its own steps goes to its scripts on stdin, and a skill
  that checks the working tree ignores paths passed to it.
- **Ends with strict last-line termination**, specified in `## Results` as the last line of its reply:
  - `done` (inline return, optionally `done: <summary>`), `done: <output>` (when writing an `output`
    port), or `done: <URL>` (when producing a URL);
  - `decision needed`: ends with a three-line block in strict order: `Options: <A> | <B>`,
    `Recommendation: <option> - <why>`, `decision needed: <question>`. A skill that can never need a
    decision writes `decision needed: none` with the reason;
  - `blocked: <reason>`.
- **Takes every answer through `decisions`, with one shared published-Markdown normalization convention.**
  A skill that can end `decision needed` accepts a `decisions` input (inline text or file path) with one
  `<question> -> <answer> (<who answered>)` line per settled answer, last line for a question holding
  (`(provisional)` holds only until a person answers). No other input carries an answer.
  **Published-Markdown `decisions` normalization:** before parsing lines, strip at most one outer
  wrapping code fence (with or without a language tag) and ignore backslash escapes before punctuation
  marks (`\[`, `\]`, `\-`, `\>`, etc.); any remaining non-blank line not matching `<question> ->
  <answer> (<who answered>)` ends `blocked: decisions is malformed`. Skills may reference this
  convention concisely ("normalized published Markdown: unwrap one code fence, unescape `\` before
  punctuation") rather than repeating a long boilerplate paragraph.
- **Names no orchestrator.** It mentions neither Warp nor what only Warp has (`factory.yaml`, foreman,
  blueprint); katana's own term, "factory repo", is fine. It serves any orchestrator by its interface.
- **Never**: asks the user, waits for approval or asks for confirmation; names `issue-tracker`, the
  tracker or one of its operations (two tokens are allowed because a contract fixes them: `tracker` as a
  value of an `origin` input, and a `Tracker search:` output line); calls a flow or local utility; calls
  a skill by slash command; reads skills from one harness's directory only (`.claude/skills/…`,
  `.codex/…`). It may call other atomic skills. Gates, loops and round limits belong to the flow or
  orchestrator that calls it.

`test/skills/atomic-contract.spec.js` enforces these structural invariants dynamically across every
skill in `src/skills/sdlc/atomic/`: no human gates, no tracker coupling, no flow/utility calls, no slash
commands, no harness-only paths, no run directories, no orchestrator names, required `## Inputs` /
`## Outputs` / `## Results` sections, strict last-line termination, 3-line `decision needed` block
ordering with a single `decisions` channel, and port-write / `output overwrites` rules strictly on
skills declaring required file/directory ports (not inline-returning skills). Words that negate a banned
phrase ("never asks the user") pass, except for run directories and Warp names.

## Flow skills

`src/skills/sdlc/flows/` holds only multi-step interactive flows (`intake`, `build-up-spec`,
`bug-intake`, `tech-design`, `slice-spec`, `implement-issue`, `create-verification-map`, `repair-pr`). A flow delegates headless steps to atomic skills, holds
the human gates and tracker I/O (through `issue-tracker`), and hands every answer — including preset
ones — through the atomic skill's `decisions` input. Material reached only on specific branches lives in
a sibling file linked from `SKILL.md`, keeping both `SKILL.md` (<= 1,500 words) and the skill's
active-path total (<= 4,500 words; `implement-issue` has an approved 4,600) within budget. `test/skills/wiring.spec.js` dynamically verifies
every flow's declared requirements against `setup-katana-skills` transitive picks, documented script CLI
flags, upstream union pins, and flat-deployment relative links.
