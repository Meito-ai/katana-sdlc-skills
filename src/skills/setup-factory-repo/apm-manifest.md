# The factory repo's apm manifest

Read when writing or refreshing step 3's manifest changes and step 4's `apm.yml`.

## Layout

The factory repo is apm-governed like any consumer: `apm.yml` and `apm.lock.yaml` tracked, `targets:`
from step 1, authored skills moved whole into apm's local skill folder (one `- ./<path>` self-reference
each, so `apm install` deploys them locally), generated harness folders (`.agents/`, `.claude/skills/`,
and the rest) gitignored.

## The upstream union

apm keeps one subset per upstream repository per install graph and silently drops every other subset
declared for the same repository. So the factory repo's manifest declares **one entry per upstream
repo**, holding the union of every subset any chosen repo's own manifest uses, plus whatever the
user's own global lockfile uses:

```yaml
dependencies:
  apm:
    - git: <upstream-repo>
      ref: <the newest pin among the repos that use it>
      skills:
        - <union of every skills: entry any chosen repo or the user's lockfile lists for this repo>
```

A repo pinning an older ref than another: the newest ref wins. Two repos pinning refs that cannot
both be satisfied by one range (an actual breaking difference, not just "older/newer patch"): a pin
conflict, put to the user as a decision in step 3, never resolved silently.

## This skill's own entries

The manifest also declares `setup-factory-repo` and `clone-code-repos` themselves, each as:

```yaml
    - git: <this skill's own repo>/src/skills/<name>
      ref: <the ref read from the user's global apm manifest for this skill>
```

so a teammate's `apm install` gets both, and every rerun of either happens from inside the factory
repo from then on.

## Child-repo cleanup (step 4)

In the same commit that removes a moved skill from a child repo: drop that skill's entry from the
child's own `apm.yml` (and from any `dependencies:` another local skill declared for it), then rerun
`apm install` there so its lockfile matches what is now installed. A child repo's CI runs
`apm install --frozen`; leaving the lockfile stale fails its next build.
