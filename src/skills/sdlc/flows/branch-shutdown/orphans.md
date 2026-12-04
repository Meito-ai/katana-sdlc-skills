# ORPHANS: what is being discarded

Read this when Step 2d gives a branch the verdict **ORPHANS**: it carries commits and files that exist
nowhere else. The branch stops until one of the resolutions below is done.

Show exactly what disappears:

```bash
git log --oneline origin/<default-branch>..<branch>
git diff --name-only origin/<default-branch>...<branch>
git rev-parse <branch>        # record this SHA in the conversation: it is the recovery handle
```

Then offer three resolutions and let the user pick one:

1. **Merge it, or open a PR** — preferred. Re-run the gate afterwards.
2. **Move the valuable commits elsewhere** (cherry-pick onto another branch), then re-run the gate.
3. **Discard deliberately** — the user names each listed file and confirms it is meant to go. Name
   the files individually; a general go-ahead does not authorize this. Only this resolution
   authorizes `git branch -D` in Step 3e.
