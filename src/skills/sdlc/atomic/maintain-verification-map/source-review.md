# Source review of one feature

The brief for step 3 of [SKILL.md](SKILL.md). A worker gets it with one feature from the plan (its ID,
surface, feature file, cases, entry points, source paths and shared dependencies), the pack's
`README.md` section for that surface, and the repository root. Run sequentially, the coordinator follows
it once per feature.

## Rules

- Read only. Never edit, create or delete a file, never commit, and never launch or drive the product:
  the coordinator owns every live run.
- Start from the feature's entry points and source paths, then follow the code they reach. When a listed
  path no longer exists, search for where its code moved before calling it gone.
- Cite every claim as `path:line` at the current HEAD. In a product map, read each repository at its
  pinned revision ([product-map.md](product-map.md)) and cite `<repo>:<path>:<line>`.

## What to check

1. **Entry points**: each route, command, exported API or screen still exists under that name, with
   the arguments and flags the driving steps use.
2. **Source paths and shared dependencies**: each path exists and still owns the behaviour; name owning
   code the feature does not list.
3. **Cases**: for each case, trace what the source does for its driving steps and compare it with its
   observable assertions. Say whether the source still produces the expected outcome, produces a
   different one, or cannot be judged without running it.
4. **Runbook**: the surface's launch, doctor, seed, authentication and teardown commands still match the
   code (script names, flags, environment variable names, ports).
5. **Missing coverage**: behaviour reachable from these entry points that no case covers.

## Return

```
Feature: <feature-id>
Assessment: current | drift | suspect
Summary: <how the feature works now, two sentences>
Entry points: <each, with path:line>
Drift:
- <what the pack says> -> <what the source says> · <path:line>
Suspect:
- <case-id> · expected <assertion> · source now <behaviour> · <path:line>
Uncovered:
- <behaviour> · <path:line>
Recipe: <the shortest live check that settles each drift or suspect claim>
```

`current` means nothing below it has an entry; write `none` under an empty heading. `suspect` means the
source appears to contradict an observable assertion. The assessment is a lead, not a verdict: the live
pass decides.
