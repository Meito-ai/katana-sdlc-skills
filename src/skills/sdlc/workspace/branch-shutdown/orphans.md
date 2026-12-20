# ORPHANS: what is being discarded

Applies when Step 2c returns **ORPHANS** (commits/files exist nowhere else). Stop until resolved.

Show what would be lost:

```bash
git log --oneline origin/<default-branch>..<branch>
git diff --name-only origin/<default-branch>...<branch>
git rev-parse <branch>   # recovery handle
```

Offer three options:

1. **Merge or open a PR** (preferred), then re-run Gate.
2. **Cherry-pick valuable commits** elsewhere, then re-run Gate.
3. **Discard deliberately**: user must name each listed file individually (a general yes is not enough).
   Only this authorizes `git branch -D` in Step 3e.
