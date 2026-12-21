# Headless use and Warp

Katana's skills work in interactive local sessions and inside headless orchestrators such as Warp.
Orchestration details (stages, blueprints, retries, artifact storage, and human gate routing) stay
in the orchestrator or factory repo — never inside Katana's reusable skills.

## Bounded worker contract

When an external orchestrator invokes Katana skills inside a worker:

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
  - Uses `tdd` and `diagnosing-bugs`, includes ADRs for approved significant decisions, runs
    applicable checks, commits tested work locally before `code-review` / `security-review`, and
    commits any review fixes before rechecking.
  - Does **not** prompt or wait for interactive human replies, does **not** push branches or open
    PRs, and does **not** write to the issue tracker unless explicitly instructed.
  - Returns a concise prose summary: commits, files changed, checks run, review findings, and any
    open blockers or design questions.
- **`open-pr` (description-only mode)** writes a complete PR description (summary, checks,
  decisions/ADRs, and linked items) to a requested file path without pushing, calling `gh` or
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
  its branch.
- Run integrated review and verification across the combined change, ensure each ADR lives in the
  repo that owns the decision, and publish linked PRs through `issue-tracker`'s **PR link**
  operation (non-closing links for shared work across multiple PRs, closing links only for the PR
  completing an item).

## Loading Katana skills in a Warp factory

Use the checkouts and skills the factory provides. Workers can run in regular clones without
creating worktrees, registering an editor workspace or enabling a Git hook. When the factory
supplies Katana and its dependencies, skip local APM installation in the target repositories.

In a Warp factory repository, load external skills with YAML skill reference files under `skills/`
(factory-wide) or `agents/<agent-name>/skills/` (scoped to one agent). Each reference file pins a
repository tag with `source:` and selects skills with `include:` / `exclude:`:

```yaml
# skills/katana.yaml
source: github.com:Meito-ai/katana-sdlc-skills@v0.22.0
include:
  - src/skills/sdlc/delivery/implement-issue
  - src/skills/sdlc/planning/check-ready
  - src/skills/sdlc/design/tech-design
  - src/skills/sdlc/delivery/security-review
  - src/skills/sdlc/delivery/open-pr
  - src/skills/sdlc/delivery/visual-pr
  - src/skills/sdlc/workspace/resolve-workspace
```

Add the companion upstream skills from `mattpocock/skills` in a second reference file (using
repository-relative paths per Warp's skill reference format):

```yaml
# skills/mattpocock.yaml
source: github.com:mattpocock/skills@v1.3.2
include:
  - skills/engineering/tdd
  - skills/engineering/diagnosing-bugs
  - skills/engineering/codebase-design
  - skills/engineering/code-review
```

Include planning skills (`src/skills/sdlc/planning/*`, `src/skills/sdlc/tracker/issue-tracker`) in
`skills/katana.yaml` (and `skills/productivity/grilling` in `skills/mattpocock.yaml`) only if your
factory runs planning stages too.

### Selecting one `code-review` implementation alongside `warp/core`

The `warp/core` blueprint requires a factory-wide `code-review` skill (`skills/code-review/SKILL.md`)
that defines the review stage's severity levels and posted review format. `mattpocock/skills` also
ships a skill named `code-review` (`skills/engineering/code-review`). Loading both at factory scope
creates a name collision.

Pick **one** `code-review` implementation per scope:

1. **Keep `warp/core`'s `code-review` factory-wide (recommended when extending `warp/core`).**
   Omit `skills/engineering/code-review` from the factory-wide `skills/mattpocock.yaml` (or exclude
   it) so every agent — including `implement-issue` — uses the factory's
   `skills/code-review/SKILL.md`:

   ```yaml
   # skills/mattpocock.yaml
   source: github.com:mattpocock/skills@v1.3.2
   include:
     - skills/engineering/tdd
     - skills/engineering/diagnosing-bugs
     - skills/engineering/codebase-design
   ```

2. **Scope `mattpocock/skills`'s `code-review` to the implementer agent only.**
   Keep `warp/core`'s `skills/code-review/SKILL.md` for the factory's review stage, and attach
   `skills/engineering/code-review` only under `agents/implementer/skills/mattpocock-review.yaml` if
   you want the implementer's self-review to use Matt Pocock's `code-review` prompt independently.

Add `security-review` from Katana to both implementer and review agents (or factory-wide) — its name
does not collide with `warp/core`.

## Example Warp stage split

Keep the blueprint minimal and let Warp own state transitions, retries, and PR submission:

1. **Design stage (when significant choices are open):** run `tech-design` with the issue/spec and
   route its proposal to a human approval gate before implementation starts.
2. **Implementer worker(s):** run `implement-issue` in bounded headless mode on provisioned target
   checkout(s). The worker returns tested commits, ADRs, check output, and prose findings without
   pushing or prompting.
3. **Review stage:** run the factory's chosen `code-review` skill plus Katana's `security-review`
   when the diff touches security-sensitive surfaces. Route blocking findings back to the
   implementer; otherwise advance.
4. **PR stage:** run `open-pr` in description-only mode (with `visual-pr` in file mode on GitHub)
   to produce the PR body, then push and open or update the PR through Warp's code-host integration.
   Humans review and merge the PR.

## What this repo verifies

Katana's offline test suite (`npm test`) and optional `multi-repo-spec` evaluation scenario exercise
the bounded headless worker contract, description-only `open-pr` / `visual-pr` output, and
multi-repo integration using isolated local Git repositories and simulated host/tracker CLIs. Live
Warp factory execution depends on your factory's own `factory.yaml`, credentials, and blueprint
configuration.
