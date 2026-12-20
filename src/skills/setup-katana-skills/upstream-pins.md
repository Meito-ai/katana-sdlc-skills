# Upstream pins and the lock

Read this when a picked skill declares an upstream in its own `apm.yml`, or when a step 5 check
fails.

## Step 1: explore

Upstreams declared by katana skills:
- `build-up-spec` -> `mattpocock/skills` (`productivity/grilling`)
- `tech-design` -> `mattpocock/skills` (`engineering/codebase-design`)
- `implement-issue` -> `mattpocock/skills` (`engineering/tdd`, `engineering/diagnosing-bugs`, `engineering/code-review`)
- `paas-pulumi-infra-setup` -> `pulumi/agent-skills` (`pulumi/pulumi-overview`, `pulumi/pulumi-best-practices`, `pulumi/pulumi-component`)

For each declared upstream, inspect existing `apm.yml` entries:
- one `git: <upstream>` entry with `ref:` and `skills:` (its subset silently wins over transitive
  ones, so it must hold the union of every path chosen skills declare);
- **per-path** entries (`mattpocock/skills/skills/<category>/<name>#<ref>`), which cause duplicate
  installs beside a subset entry.

## Step 2: question

If per-path entries exist for an upstream a picked skill declares, recommend consolidating them into
one `git: <upstream>` entry holding every needed path at a ref satisfying the declared range.

## Step 5: install

Before running `apm install`:

1. Convert accepted per-path pins into one grouped entry:
   ```yaml
   - git: mattpocock/skills
     ref: <agreed ref>
     skills:
       - <category>/<name>
   ```
2. When any chosen skill declares a `skills:` selection on `mattpocock/skills`, ensure one direct
   `git: mattpocock/skills` entry holds every required path (`ref: "^1.3.2"` if creating new),
   preserving any extra paths the consumer already uses.

When `apm install` stops on a content-hash mismatch for an upstream this run changed, delete that
upstream's entries from `apm.lock.yaml` and rerun, leaving the rest locked.

## When a step 5 check fails

Regenerate the lock: confirm `.claude/skills/` and `.agents/skills/` are gitignored and hold only
apm-deployed files (stop and ask if anything else is there), delete them and `apm.lock.yaml`, run
`apm install`, and verify `apm install --frozen` again. Warn that the lockfile diff will be large.
