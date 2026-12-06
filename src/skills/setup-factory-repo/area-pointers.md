# Area files, past about 20 repos

Read when step 1 chose more than about 20 repos: naming one pointer per repo in `AGENTS.md` itself
would make the always-loaded file long, so pointers move to one file per area instead.

## Splitting

Ask the user to name the areas (a short word each: `payments`, `platform`, `mobile`, ...) and which
chosen repo falls in which; recommend grouping by the chosen repos' remote owner or path prefix when
that already sorts them sensibly. Each area gets one file, `docs/repos/<area>.md`, holding a
`## Other Repos` heading and that area's pointer lines, in the exact line format
[SKILL.md](SKILL.md#pointer-format) gives.

## The managed block then holds

```markdown
<!-- factory-repo:start -->
## Other Repos

`../<dir>` is relative to the factory repo itself, which is its container in the bare-clone layout,
never one of its worktrees: every repo sits beside it, in the team folder.

By area: [payments](docs/repos/payments.md), [platform](docs/repos/platform.md), ...

## Working in another repo
...
<!-- factory-repo:end -->
```

The `## Working in another repo` section stays in `AGENTS.md` itself either way: it is short and
always relevant, not per-area.

## Rerunning

A repo moving between areas, or a new area appearing, is a decision in step 3 like any other; the
affected area files are rewritten whole, the untouched ones left alone.
