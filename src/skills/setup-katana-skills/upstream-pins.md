# Upstream pins and the lock

Read this when a picked skill declares an upstream in its own `apm.yml` (`build-up-spec`,
`build-issue`, `draft-design`, `paas-pulumi-infra-setup`, `setup-factory-repo` or `clone-code-repos`),
or when a step 5 check fails.

## Step 1: explore

The upstreams the chosen skills declare in their own `apm.yml`: `build-up-spec` declares
`mattpocock/skills` (`productivity/grilling`), `build-issue` declares `mattpocock/skills`
(`engineering/tdd`, `engineering/diagnosing-bugs`), `draft-design` declares `mattpocock/skills`
(`engineering/codebase-design`), `paas-pulumi-infra-setup` declares `pulumi/agent-skills`.
`setup-factory-repo` and `clone-code-repos` each declare `grilling` by its folder path,
`mattpocock/skills/skills/productivity/grilling`, so a user-wide install deploys it too. A folder-path
declaration needs no path in the union entry below. For each, the `apm.yml` entries of that upstream,
in either form:

- one `git: <upstream>` entry, its `ref:` and its `skills:` list. Its subset silently wins over the
  declared ones, so it must include every path the chosen skills declare.
- **per-path** entries, one string per skill, e.g. `mattpocock/skills/skills/<category>/<name>#<ref>`.
  Note the ref they share, or that they differ.

## Step 2: question

**Upstream pins** (per-path entries found for an upstream that a picked skill declares). Per-path
entries do not override the declared requirement, so apm resolves a second copy of the upstream and
deploys the same skill twice. Recommend converting them to one `git: <upstream>` entry whose `skills:`
list holds every path (relative to the upstream's `skills/` directory), at a ref that contains the
pinned commit and satisfies the declared range: a release tag when one exists, else a commit.

## Step 5: install

Before running `apm install`:

1. Convert each per-path upstream pin the user accepted into the agreed entry:
   ```yaml
   - git: mattpocock/skills
     ref: <agreed ref>
     skills:
       - <category>/<name>   # one line per former per-path entry
   ```
2. When a chosen skill declares a `skills:` selection on `mattpocock/skills`, make one direct
   `git: mattpocock/skills` entry hold every path the chosen skills select: add the missing paths to
   the entry's `skills:` list, or, with no entry, create one at the declared `ref:` (`"^1.3.2"`). apm
   0.32 keeps one subset per upstream (0.39.4 merges them), and a direct entry wins over the skills' own
   declarations; without one, two skills that declare different paths lose one set silently. Every path the entry already holds stays: the consumer
   may use it for its own work, as with an `engineering/code-review` an older `implement-issue` needed.

When `apm install` stops on a content-hash mismatch for an upstream whose entries this run changed,
delete that upstream's entries from `apm.lock.yaml` and rerun. Leave the rest of the graph at its locked
versions, which `apm install --update` would re-resolve.

## When a step 5 check fails

Regenerate the lock: delete `.claude/skills/`, `.agents/skills/` and `apm.lock.yaml`, run
`apm install`, and verify again. Before deleting, confirm both directories are gitignored and hold only
paths `apm.lock.yaml` lists as deployed; name anything else and ask. Tell the user the lockfile diff will
be large: a fresh lock lists every deployed file.
