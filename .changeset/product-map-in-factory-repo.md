---
"katana-sdlc-skills": minor
---

`create-verification-map` and `maintain-verification-map` now keep one product map in the factory repo, instead of a pack in each child repo:

- `create-verification-map`, run from a factory repo, drafts one map across the child repos the product runs from, in the factory repo's own `docs/verification`. It pins each child at the full revision of its fetched default branch and proves the map at those revisions. On your approval it commits the map and its `Verification:` line on the factory repo's current branch. Children get no commit, branch or katana block. It now needs `resolve-workspace` in a factory repo: rerun `/setup-katana-skills` to install it.
- `maintain-verification-map` drops the `repo`, `ref` and `branch` inputs. Run it on a clean checkout of the factory repo's branch: it pins each child the map lists (or takes `participants`), reads their code at those revisions, sweeps their churn and lands a repair in the factory repo. A caller that passed `repo` for a child now audits the factory repo's map instead.
- A product map's `README.md` lists its code repos under `## Repositories` and qualifies source paths and shared dependencies as `<repo>:<path>`; the index checker reports a qualifier naming no listed repo and an unqualified path.

Existing packs in child repos are left where they are and still work when the skills run inside that child.
