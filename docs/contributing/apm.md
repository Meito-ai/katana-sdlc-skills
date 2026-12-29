# APM: dependencies, pins and installs

Read this before changing `apm.yml`, `apm.lock.yaml`, a skill's own `apm.yml`, an upstream pin, or how consumers install katana. [AGENTS.md](../../AGENTS.md) holds the rules every session needs.

## Requires apm 0.39.x

`apm.yml` pins upstream by **semver range** (`ref: "^1.3.2"`). The range resolver does not exist
before apm **0.16.0**, so an older CLI fails outright. `apm.lock.yaml` is `lockfile_version "4"`,
written by 0.39.4: on 0.39.x, `apm install --frozen` rejects the older v2 lockfile ("has no locked
content hash" on every local skill). CI pins `v0.39.4` in `.github/actions/setup-apm/action.yml`,
which the release workflow uses too; keep them in step. With `CI` set and a lockfile present, a
plain `apm install` on 0.39.x runs as `--frozen`, so a CI step that must update the lockfile passes
`--no-frozen`.

```bash
apm --version          # must report 0.39.x
apm self-update        # or: brew upgrade apm
```

> **Note on consumers:** consumers pin an exact tag, never a range: a marketplace install rejects
> one. The marketplace install is verified with apm 0.32.0 and again with 0.39.4; existing published
> skills still ask for apm >= 0.32.0, while optional `ux-design` requires apm >= 0.39.4 for
> per-dependency `targets:` scoping.

## Re-recording the lockfile after a rebase

A rebase that brings in or adds skill files leaves `apm.lock.yaml` out of step with `src/skills/`,
and CI's `apm install --frozen` rejects it. Run `apm install --frozen` locally before pushing, and
when it fails:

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
directory, never the root one: the root `dependencies:` do not reach them. So the moment a published
skill delegates to an upstream skill, give that skill its own `apm.yml` declaring it —
`src/skills/sdlc/delivery/implement-issue/apm.yml` and
`src/skills/paas/paas-pulumi-infra-setup/apm.yml` are examples — or the consumer receives a skill
that cannot work. Its `version:` is kept equal to `package.json` by `scripts/sync-apm-version.js`,
which CI checks.

**Four traps:**

- **One upstream repo, one subset, on apm 0.32.** apm 0.32.0 dedupes by repo, so when an install
  graph declares the same upstream with different subsets, it keeps one and silently drops the rest.
  A direct entry beats a transitive one, so the fix is a direct entry holding the union of every
  subset. Here, the root `apm.yml` lists the union of every `mattpocock/skills` path published skills
  select (`build-up-spec`, `tech-design`, and `implement-issue`), and `setup-katana-skills` writes
  that union entry for consumers.
- **A user-wide install parks a `skills:` selection on a native plugin.** With apm 0.39.4 and the
  `claude` target, `apm install -g` skips a dependency that selects skills from a repo Claude loads
  as a whole plugin, such as `mattpocock/skills`. A skill meant for user-wide install declares its
  upstream skill by folder path or inlines what it needs (`setup-factory-repo` and `clone-code-repos`
  carry `interview.md`).
- **A consumer's own pin wins, silently.** If a consumer already depends on `mattpocock/skills` at
  an older ref, that ref is what gets installed; our `^1.3.2` is ignored with no diagnostic. Every
  published skill therefore **also states its upstream requirement in prose in its own `SKILL.md`**.
- **A skill's `apm.yml` never declares another katana skill.** In this repo, a git copy pulled in
  transitively replaces the local self-reference ("last installed wins"), deploying the *published*
  version over the one you are editing. A skill that calls a sibling says so in its `SKILL.md`,
  `setup-katana-skills` installs both, and `scripts/validate-skills.js` rejects the declaration.

## Why seven skills carry a copy of `interview.md`

`setup-factory-repo`, `clone-code-repos`, `setup-katana-skills`, `build-up-spec`, `bug-intake`,
`tech-design`, and `ux-design` each ship the same `interview.md`: the rounds protocol of `grilling`
(`mattpocock/skills` v1.3.2, MIT), adapted with katana's question format, numbering, compact replies
and approvals, and credited in each skill's frontmatter and `LICENSE-mattpocock-skills`.

The factory skills started it because a user-wide install conflicts when another skill manager
already linked `~/.claude/skills/grilling`. The other interviewing skills carry the same copy so
every Katana interview asks, numbers, and approves consistently; `build-up-spec` still declares
upstream `grilling` as well. `test/skills/copies-and-licenses.spec.js` keeps all seven copies
byte-identical.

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
apm install "Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills#v0.25.0"
```

```yaml
# consumer apm.yml
dependencies:
  apm:
    - git: Meito-ai/katana-sdlc-skills/src/skills/sdlc/workspace/branch-shutdown
      ref: v0.25.0
```

`setup-katana-skills` recognises all three forms. The marketplace is the generated file
`.claude-plugin/marketplace.json`: one entry per skill under `src/skills/`, named by its frontmatter
`name:`, at `v<package.json version>`. `scripts/sync-apm-version.js` writes it, and its `--check`
(CI's `npm run check-version`) fails on a stale file or a skill with no entry.

**When a skill is added, removed, moved, or changes what it needs from its host repo, update
`setup-katana-skills`** (`skills.md`, `migrations.md`, `upstream-pins.md`, and `agents-block.md`).

## Note on duplicate skills

Several upstream skills may also be installed **user-globally** on your machine by another manager
(e.g. `~/.agents/.skill-lock.json`, symlinked into `~/.claude/skills/`). Project scope is
deliberately the source of truth *here*: expect to see the same skill name in both places.
