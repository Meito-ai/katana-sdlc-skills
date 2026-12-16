# Upstream pins and the lock

Read this when a picked skill declares an upstream in its own `apm.yml`, or when a step 5 check fails.

## Step 1: explore

The upstreams the chosen skills declare: `build-up-spec` declares `mattpocock/skills`
(`productivity/grilling`), `build-issue` declares `mattpocock/skills` (`engineering/tdd`,
`engineering/diagnosing-bugs`), `draft-design` declares `mattpocock/skills`
(`engineering/codebase-design`), `paas-pulumi-infra-setup` declares `pulumi/agent-skills`. For each,
the `apm.yml` entries of that upstream, in either form:

- one `git: <upstream>` entry, its `ref:` and its `skills:` list. Its subset silently wins over the
  declared ones, so it must include every path the chosen skills declare.
- **per-path** entries, one string per skill (`mattpocock/skills/skills/<category>/<name>#<ref>`), and
  whether they share a ref.

## Step 2: question

**Upstream pins** (per-path entries for an upstream a picked skill declares). They do not override the
declared requirement, so apm deploys the same skill twice. Recommend one `git: <upstream>` entry whose
`skills:` list holds every path (relative to the upstream's `skills/`), at a ref that contains the
pinned commit and satisfies the declared range: a release tag when one exists, else a commit.

## Step 5: install

Before running `apm install`:

1. Convert each accepted per-path pin into the agreed entry:
   ```yaml
   - git: mattpocock/skills
     ref: <agreed ref>
     skills:
       - <category>/<name>   # one line per former per-path entry
   ```
2. When a chosen skill declares a `skills:` selection on `mattpocock/skills`, make one direct
   `git: mattpocock/skills` entry hold every selected path: add the missing ones, or create the entry at
   the declared `ref:` (`"^1.3.2"`). apm 0.32 keeps one subset per upstream and a direct entry wins, so
   without it one skill's paths are lost silently. Keep every path the entry already holds.

When `apm install` stops on a content-hash mismatch for an upstream this run changed, delete that
upstream's entries from `apm.lock.yaml` and rerun, leaving the rest locked; `apm install --update` would re-resolve it.

## When a step 5 check fails

Regenerate the lock: delete `.claude/skills/`, `.agents/skills/` and `apm.lock.yaml`, run
`apm install`, and verify again. First confirm both directories are gitignored and hold only paths
`apm.lock.yaml` lists as deployed; name anything else and ask. Warn that the fresh lock's diff is large.
