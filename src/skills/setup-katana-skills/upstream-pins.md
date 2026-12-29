# Upstream pins and the lock

Read this when a picked skill declares an upstream in its own `apm.yml`, or when a step 5 check
fails.

## Step 1: explore

Upstreams declared by katana skills:
- `build-up-spec` -> `mattpocock/skills` (`productivity/grilling`)
- `tech-design` -> `mattpocock/skills` (`engineering/codebase-design`)
- `ux-design` -> `pbakaus/impeccable` (`0e1a11e3f501388468b5d9949534f95a45dbb554` / `skill-v4.13.22`: `.agents/skills/impeccable` for non-Claude targets, `.claude/skills/impeccable` for `claude`), `anthropics/knowledge-work-plugins` (`cda82fc853026cda5cfac488ea6d931cf5c89859`: `design/skills/design-critique`, `design/skills/design-handoff`)
- `implement-issue` -> `mattpocock/skills` (`engineering/tdd`, `engineering/diagnosing-bugs`, `engineering/code-review`)
- `paas-pulumi-infra-setup` -> `pulumi/agent-skills` (`pulumi/pulumi-overview`, `pulumi/pulumi-best-practices`, `pulumi/pulumi-component`)

Inspect `apm.yml` and `apm --version` for:
- a `git: <upstream>` entry with `skills:` (must hold the union of every chosen skill's paths);
- per-path entries (`mattpocock/skills/skills/<category>/<name>#<ref>`), which duplicate installs;
- `ux-design` incompatibilities: `apm < 0.39.4` (needed for `targets:`), a conflicting `pbakaus/impeccable` ref or untargeted root pin, or a conflicting `anthropics/knowledge-work-plugins` ref or whole `design` plugin pin (pulls connectors/MCP).

## Step 2: question

- Recommend consolidating per-path `skills:`-upstream entries into one grouped `git: <upstream>` entry.
- For any `ux-design` conflict or older APM, **never silently replace user choices**. Name the conflicting entry, ref, path, or version, explain why it fails, and offer: align the pin (or `apm self-update`), drop the conflicting direct pin so transitive pins apply, or deselect `ux-design`.

## Step 5: install

Before `apm install`:

1. When any chosen skill declares a `skills:` selection on `mattpocock/skills`, ensure one direct
   `git: mattpocock/skills` entry (`ref: "^1.3.2"` if new, consolidating any accepted per-path
   pins) holds every required path plus any extra consumer paths.
2. For `ux-design`, rely on its `apm.yml` (applying only approved resolutions). On opt-out, run `apm prune` if orphaned transitive upstreams remain, keeping direct user pins.

On a content-hash mismatch for an upstream this run changed, delete only its entries from `apm.lock.yaml` and rerun.

## When a step 5 check fails

Confirm `.claude/skills/` and `.agents/skills/` are gitignored and apm-only (else stop and ask), delete them and `apm.lock.yaml`, run `apm install`, and rerun `apm install --frozen`. Warn that the lockfile diff will be large.
