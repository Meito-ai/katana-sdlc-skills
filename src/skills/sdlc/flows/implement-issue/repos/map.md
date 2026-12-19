# Updating the product map

Step 5 of [build.md](build.md), only when `workspace`'s `Map` is not `none`.
`<map>` is `workspace`'s `Map` path, relative to the home checkout.
Run `node <skill-dir>/scripts/home-map.mjs open --home <home Checkout> --branch <branch>`: it prints a
detached home `worktree` outside every checkout (at the branch when a resumed run made one) and its
`dir`. There, run `build-issue` with `checkout=<worktree>`, `repo=<home>`,
`verification-map` set to `<worktree>/<map>`, `code-diffs` holding one `<repo>@<baseSha>..<head>: <worktree>`
line per changed target, `checks` set to `node <build-issue dir>/scripts/check-pack-index.mjs
<worktree>/<map>`, `issue`, `prd`, `design`, `decisions` and `output=<run>/home/build-0.md`. Then run
`node <skill-dir>/scripts/home-map.mjs close --dir <dir> --map <map>`. `map: changed` names the home
branch holding the map-only commit; `unchanged` leaves the home's history and branches as they were.
Keep `base` and `candidate`. Run `close` whatever `build-issue` ends with, so the worktree goes and any
map commit survives for a resume; then a `blocked` result from any of these stops the run.
