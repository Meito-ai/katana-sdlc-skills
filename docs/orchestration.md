# Factory orchestration and headless workers

The factory orchestrator should follow the [Open Factory Spec (OFS)](https://www.warp.dev/open-source/open-factory-spec).
Define the factory in `factory.yaml` and supporting files. Use the
[specification for the declared schema version](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md)
to configure workers, skills, runners and optional blueprint stages. Keep retries, artifact
storage and approval routing in the factory configuration or orchestrator.

OFS defines the factory configuration. The following contract describes how Katana divides
work between the orchestrator and its workers.

## Bounded worker contract

Use the assigned checkout, branch and skills. A worker can run in a regular clone without
creating worktrees, registering an editor workspace or enabling a Git hook. When the factory
supplies Katana and its dependencies, skip local APM installation in the target repositories.

- **The orchestrator owns** workspace provisioning, branch/PR lifecycle, tracker state transitions,
  retries, and human approval gates (spec approval, significant technical design approval, and PR
  merge).
- **The worker receives** the task context (issue, spec, approved design decisions, target repos,
  and verification commands) in its prompt or mounted workspace.
- **`implement-issue` (bounded headless mode)** follows
  [`implement-issue/headless.md`](../src/skills/sdlc/delivery/implement-issue/headless.md):
  - Performs only the assigned task in the provisioned checkout(s).
  - Follows routine patterns directly; if a significant open technical decision or unclear blocker
    remains unresolved, stops and reports the options and recommendation in prose instead of
    guessing or blocking on an interactive prompt.
  - On a rerun, continues from the commits already on the branch. If a finished requirement changed in
    the spec since, stops and names it without changing code.
  - Uses `tdd` and `diagnosing-bugs`, includes ADRs for approved significant decisions, runs
    applicable checks, commits tested work locally before `code-review` / `security-review`, and
    commits any review fixes and the cuts of its [cut pass](../src/skills/sdlc/delivery/open-pr/cut-pass.md)
    before rechecking.
  - Does **not** prompt or wait for interactive human replies, does **not** push branches or open
    PRs, and does **not** write to the issue tracker unless explicitly instructed.
  - Returns a concise prose summary: commits, files changed, checks run, review findings, the cut pass
    result, and any open blockers or design questions. Pass that result on to `open-pr`.
- **`open-pr` (description-only mode)** writes a complete PR description (summary, checks,
  cut pass result, decisions/ADRs, and linked items) to a requested file path without pushing, calling `gh` or
  `glab`, touching the code host, or modifying the tracker. When `visual-pr` is installed, it adds
  its visual block in file mode (`cli.mjs write --output <file>`) so the orchestrator can submit
  the body via its own PR integration.

## Multi-repo workspaces

For work spanning several repositories in a factory repo:

- Keep **`## Repository scope`** on the issue or spec portable (repo names, roles, evidence, and
  ADR ownership — no local file paths).
- Let each worker resolve its own checkouts with `resolve-workspace` (or pass workspace bindings in
  the [bindings format](../src/skills/sdlc/workspace/resolve-workspace/bindings.md)).
- Run independent target repositories in parallel bounded workers, each returning tested commits on
  its branch. Tell each one that it builds part of a larger delivery, so it leaves out the cut pass.
- Run integrated review, verification and the cut pass across the combined change, ensure each ADR lives in the
  repo that owns the decision, and publish linked PRs through `issue-tracker`'s **PR link**
  operation (non-closing links for shared work across multiple PRs, closing links only for the PR
  completing an item).

## Loading Katana skills

OFS makes `skills/<skill-name>/SKILL.md` available to all workers. To give a worker its own
version, place the complete skill directory under `workers/<worker-name>/skills/`. The
[worker-specific skill takes precedence](https://github.com/warpdotdev/open-factory-spec/blob/main/SPEC.md#skills-precedence)
for that worker.

For shared skills from Git, use [OFS import files](https://github.com/warpdotdev/open-factory-spec/blob/main/schemas/import.schema.json).
These examples use OFS 0.2.0. Put each file under `imports/` beside the factory's `factory.yaml`.
Each source pins a release, and `skills.include` selects paths relative to that repository.

```yaml
# imports/katana.yaml
source: github.com:Meito-ai/katana-sdlc-skills@v0.25.0
skills:
  include:
    - src/skills/sdlc/delivery/implement-issue
    - src/skills/sdlc/planning/check-ready
    - src/skills/sdlc/design/tech-design
    - src/skills/sdlc/delivery/security-review
    - src/skills/sdlc/delivery/open-pr
    - src/skills/sdlc/delivery/visual-pr
    - src/skills/sdlc/workspace/resolve-workspace
    - src/skills/sdlc/tracker/issue-tracker
```

Add the upstream skills used by the implementation and design workers.

```yaml
# imports/mattpocock.yaml
source: github.com:mattpocock/skills@v1.3.2
skills:
  include:
    - skills/engineering/tdd
    - skills/engineering/diagnosing-bugs
    - skills/engineering/codebase-design
    - skills/engineering/code-review
```

For planning stages, add the relevant Katana planning skills and their dependencies, such as
`skills/productivity/grilling` from `mattpocock/skills`.

### Choosing a code review skill

Choose one shared `code-review` skill. If the factory already provides it, omit
`skills/engineering/code-review` from the upstream import. To give only the implementer a
different self-review procedure, install that skill at
`workers/implementer/skills/code-review/SKILL.md`. The review worker still uses the shared
version. Katana's `security-review` is a separate skill.

**Example with Warp Factories.** A factory extending `warp/core` can keep the blueprint's
shared `code-review` so the review stage retains its severity levels and reporting format.
If using [Warp skill reference files](https://docs.warp.dev/factories/factory-skills/) instead
of OFS imports, place the references in `skills/` or `workers/<worker-name>/skills/` and use
top-level `source` and `include` fields. Choose one loading method per skill.

## Example blueprint

The orchestrator manages transitions, retries and PR submission.

1. **Design.** When significant choices remain open, run `tech-design` with the issue or spec.
   Route its proposal to a human for approval before implementation starts.
2. **Implementation.** Run `implement-issue` in bounded headless mode in the assigned checkouts.
   Each worker returns tested commits, ADRs, check output and findings without pushing or prompting.
3. **Review.** Run the chosen `code-review` skill. Add Katana's `security-review` for changes
   to security-sensitive code. Send blocking findings back to the implementer.
4. **Publication.** Run `open-pr` in description-only mode with `visual-pr` in file mode on GitHub.
   The orchestrator pushes the commits and opens or updates the PR through its code host integration.
   Humans review and merge the PR.

## What this repo verifies

Katana's offline test suite (`npm test`) and optional `multi-repo-spec` evaluation scenario exercise
the bounded headless worker contract, description-only `open-pr` / `visual-pr` output, and
multi-repo integration using isolated local Git repositories and simulated host/tracker CLIs. To
verify a live deployment, run the workflow with your factory definition, runner and credentials.
