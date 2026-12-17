# APM: dependencies, pins and installs

Read this before changing `apm.yml`, `apm.lock.yaml`, a skill's own `apm.yml`, an upstream pin, or how consumers install katana. [AGENTS.md](../../AGENTS.md) holds the rules every session needs.

## Requires apm 0.39.x

`apm.yml` pins upstream by **semver range** (`ref: "^1.3.2"`). The range resolver does not exist
before apm **0.16.0**, so an older CLI fails outright. `apm.lock.yaml` is `lockfile_version "4"`,
written by 0.39.4: on 0.39.x, `apm install --frozen` rejects the older v2 lockfile ("has no locked
content hash" on every local skill), and apm says to commit a v4 lockfile only once CI runs 0.37 or
later. CI pins `v0.39.4` in `.github/actions/setup-apm/action.yml`, which the release workflow uses
too; keep them in step. With `CI` set and a lockfile present, a plain `apm install` on 0.39.x runs as
`--frozen`, so a CI step that must update the lockfile passes `--no-frozen`.

```bash
apm --version          # must report 0.39.x
apm self-update        # or: brew upgrade apm
```

> **Note on consumers:** consumers pin an exact tag, never a range: a marketplace install rejects
> one. The marketplace install is verified with apm 0.32.0 and again with 0.39.4, and the published
> skills still ask for apm >= 0.32.0. Old CLIs (verified with 0.14.2) also
> silently strip newer lockfile fields on write (the `deployments` ownership ledger,
> `declared_license`, `resolved_tag`, …), so `apm install` there churns the lockfile until the
> consumer moves to 0.32.x or later.

## Re-recording the lockfile after a rebase

A rebase that brings in or adds skill files leaves `apm.lock.yaml` out of step with `src/skills/`,
and CI's `apm install --frozen` rejects it. Run `apm install --frozen` locally before pushing (the
local Checks include it), and when it fails:

1. Move the deployed copies the lockfile does not record (`.claude/skills/<name>/` and
   `.agents/skills/<name>/`) out of the working tree, for example into `"$TMPDIR"`, so the next
   install deploys and records them afresh.
2. Run `apm install` and commit `apm.lock.yaml`.
3. Rerun `apm install --frozen`: it passes once the lockfile matches.

## Upstream dependencies — load-bearing

| Where | Reaches consumers? | Use for |
|---|---|---|
| `dependencies:` in the **skill's own** `apm.yml` | **Yes**, with that skill | upstream skills **that skill invokes** |
| `devDependencies:` in the root `apm.yml` | No | authoring-time helpers and self-references |

Consumers install a skill **by its subpath**, and a subpath install reads the `apm.yml` in that
directory, never the root one: the root `dependencies:` do not reach them (verified with apm 0.32.0
and again with 0.39.4, on a local-path subpath install; a per-skill `apm.yml` did carry its
dependencies). So the moment a
published skill delegates to an upstream skill, give that skill its own `apm.yml` declaring it —
`src/skills/paas/paas-pulumi-infra-setup/apm.yml` is the example — or the consumer receives a skill
that cannot work. Its `version:` is kept equal to `package.json` by `scripts/sync-apm-version.js`,
which CI checks.

**Four traps:**

- **One upstream repo, one subset, on apm 0.32.** apm 0.32.0 dedupes by repo, so when an install
  graph declares the same upstream with different subsets (the root `devDependencies:` and each
  skill's `apm.yml` included), it keeps one and silently drops the rest — no error, no warning. A
  direct entry beats a transitive one (verified with apm 0.32.0), so the fix is a direct entry
  holding the union of every subset. apm 0.39.4 merges the subsets instead, direct or transitive
  (verified: the lockfile's `skill_subset` holds the union), but consumers may still run 0.32, so the
  union stays. Here, that is the root entry: it lists every `mattpocock/skills` path a published skill
  selects (`build-up-spec`'s, `build-issue`'s and `draft-design`'s), and a skill that selects a new
  path adds it there. In a consumer, `setup-katana-skills` writes that union entry, since those skills
  select different subsets of the same repo. A skill that declares an upstream skill **by folder
  path** (`git: mattpocock/skills/skills/productivity/grilling`) is a separate package, not a subset,
  and needs no path in the union (verified with apm 0.32.0 and 0.39.4, beside a union that omits it). Beside a selection of the same skill, apm deploys it twice and warns
  `1 skill replaced by a different package (last installed wins)`; when both resolve the same tag the
  two copies are identical (verified with apm 0.39.4).
- **A user-wide install parks a `skills:` selection on a native plugin.** With apm 0.39.4 and the
  `claude` target, `apm install -g` skips a dependency that selects skills from a repo Claude loads as
  a whole plugin, such as `mattpocock/skills` ("Parked native plugin mattpocock/skills: Claude loads
  whole plugins, so its skills: selection cannot be honored"), and installs the skill without it. A
  repo install is unaffected. So a skill meant to be installed user-wide declares its upstream skill
  by folder path, or inlines the part it needs: `setup-factory-repo` and `clone-code-repos` carry
  their own `interview.md`, adapted from `grilling`, because a user-wide `grilling` installed by
  another manager makes apm refuse the install ("conflicts with unmanaged file").
- **A consumer's own pin wins, silently.** If a consumer already depends on `mattpocock/skills` at
  an older ref, that ref is what gets installed; our `^1.3.2` is ignored with no diagnostic
  (verified again with apm 0.39.4: a consumer's `v1.3.0` beat `build-up-spec`'s `^1.3.2`). So
  every published skill must **also state its upstream requirement in prose in its own `SKILL.md`**
  (e.g. "Requires the `grilling` skill from `mattpocock/skills` >= v1.3.2"). The declaration
  automates the happy path; the prose is what makes the degraded path legible.
- **A skill's `apm.yml` never declares another katana skill.** In this repo, a git copy pulled in
  transitively replaces the local self-reference (`1 skill replaced by a different package (last
  installed wins)`, in either entry order; verified with apm 0.32.0 and again with 0.39.4). `apm install` would then deploy
  the *published* version over the one you are editing. A skill that calls a sibling says so in its
  `SKILL.md`, `setup-katana-skills` installs both, and `scripts/validate-skills.js` rejects the
  declaration.

## Why seven skills carry a copy of `interview.md`

`setup-factory-repo`, `clone-code-repos`, `setup-katana-skills`, `build-up-spec`, `bug-intake`,
`tech-design` and `implement-issue` each ship the same `interview.md`: the rounds protocol of
`grilling` (`mattpocock/skills` v1.3.2, MIT), adapted with katana's question format, numbering,
compact replies and approvals, and credited in each skill's frontmatter and
`LICENSE-mattpocock-skills`.

The factory skills started it. They used to declare `grilling` instead, and that failed where it
matters most: a lead installs `setup-factory-repo` **user-wide**, and when another skill manager (the
`skills` CLI) already linked `~/.claude/skills/grilling`, apm refuses the install ("conflicts with
unmanaged file"). apm 0.39.4 has no reuse-if-present or optional dependency, `--force` does not get
past the symlink, and the conflict happens before any katana skill can run. Dropping the declaration
without a copy would leave a skill that stops at its first decision. The other interviewing skills
then took the same file so every katana interview asks, numbers and approves the same way;
`build-up-spec` still declares upstream `grilling` as well.

The other options cost more. A shared katana `interview` skill is a dependency on a sibling, which an
`apm.yml` may not declare (see the trap above), so the lead would install two skills by hand. Telling
the user to delete their `grilling` edits a machine we do not own.

The price is seven copies that must stay byte-identical, which `test/skills/copies-and-licenses.spec.js`
enforces, and upstream changes to `grilling` no longer arrive on their own: to take one, edit every
`interview.md` the same way and bump the version in each `adapted-from`.

## How consumers install this repo

By name, from the `katana` marketplace; the registration is per machine, so `apm.yml` never records
it and a teammate's plain `apm install` needs none:

```bash
apm marketplace add Meito-ai/katana-sdlc-skills --name katana
apm install setup-katana-skills@katana
apm install branch-shutdown@katana
```

Each install writes an exact-tag pin to the consumer's `apm.yml`:

```yaml
- git: https://github.com/Meito-ai/katana-sdlc-skills
  path: src/skills/setup-katana-skills
  ref: vX.Y.Z
```

Without the marketplace, by subpath, in either form:

```bash
apm install "Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills#v0.21.0"
```

```yaml
# consumer apm.yml
dependencies:
  apm:
    - git: Meito-ai/katana-sdlc-skills/src/skills/sdlc/utilities/branch-shutdown
      ref: v0.21.0
```

`setup-katana-skills` recognises all three forms. The marketplace is the generated file
`.claude-plugin/marketplace.json`: one entry per skill under `src/skills/`, named by its frontmatter
`name:`, at `v<package.json version>`. `scripts/sync-apm-version.js` writes it, and its `--check` (CI's
`npm run check-version`) fails on a stale file or a skill with no entry.

A bare repo-root reference deploys **nothing**: apm only auto-discovers `.apm/skills/<name>/` for a
package whose `apm.yml` has dependencies, and this repo authors under `src/skills/` instead.

Installing is half the job: most skills also need **wiring** into the consumer's `AGENTS.md` /
`CLAUDE.md` (the always-on rules, the repo-specific commands a skill defers to). That is
**`setup-katana-skills`**, which detects the skills already installed, offers the rest, and writes one
marker-delimited `## Katana skills` block. **When a skill is added, removed, or changes what it needs
from its host repo, update `setup-katana-skills`** (its skill table and `agents-block.md`) —
otherwise consumers install a skill nothing tells their agents to use. Keep the block to what the skill
itself cannot say: always-on rules and facts about the host repo.

## Note on duplicate skills

Several of these skills are probably already installed **user-globally** on your machine by a
different manager (the `skills` CLI, via `~/.agents/.skill-lock.json`, symlinked into
`~/.claude/skills/`). Project scope is deliberately the source of truth *here*: a repo whose product
is skills cannot have its toolchain depend on an unpinned global installer. Expect to see the same
skill name in both places.
