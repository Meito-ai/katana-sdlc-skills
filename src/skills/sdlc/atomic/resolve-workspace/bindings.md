# Workspace bindings

The format this skill returns, and the one a skill taking a `workspace` input accepts. Markdown with
`Key: value` lines: a header, then one `## <name>` section per repo, the home first.

```markdown
Workspace: factory
Team folder: /abs/team
Fetched: no
Knowledge base: /abs/team/factory/main/docs
Standards: /abs/team/factory/main/AGENTS.md, /abs/team/factory/main/docs/CODING_STANDARDS.md
ADRs: /abs/team/factory/main/docs/adr/0007-api-versioning.md
Map: none
Blocking: none

## factory
Role: home
Remote: git@github.com:acme/factory.git
Layout: bare-clone
Path: /abs/team/factory
Checkout: /abs/team/factory/main (main)

## shop-web
Role: target
Evidence: item: "checkout page" (R2); code: CheckoutApi posts orders to orders-api
Remote: git@github.com:acme/shop-web.git
Layout: bare-clone
Path: /abs/team/shop-web
Checkout: /abs/team/shop-web/main (main)
Worktrees: /abs/team/shop-web/feat-x, /abs/team/shop-web/main
Default branch: origin/main
Available: yes
Instructions: AGENTS.md, CLAUDE.md
Standards: CONTRIBUTING.md
ADRs: docs/adr/0003-state-management.md
Commands:
- lint: `npm run lint` (package.json scripts)
- typecheck: `npx tsc --noEmit` (.github/workflows/ci.yml: job check)
- test: `npm test` (AGENTS.md)
- single-test: `npx vitest run <file>` (AGENTS.md)

## payments
Role: dependency
Evidence: code: orders-api PaymentsClient charges through payments; map: checkout-pay
Remote: git@github.com:acme/payments.git
Layout: plain
Path: /abs/team/payments
Available: no (not on disk; clone from git@github.com:acme/payments.git)
Effect: evidence gap

## legacy-admin
Role: unrelated
Available: no (not on disk)
Effect: none
```

## Header

- **`Workspace`**: `factory` or `single`, from the inventory's `home.workspace`.
- **`Team folder`**: the inventory's `teamFolder`.
- **`Fetched`**: `no`. This skill reads `origin/<default>` as last fetched, without fetching. A caller
  that fetched before writing its own bindings writes `yes`.
- **`Knowledge base`**, **`Standards`**, **`ADRs`** and **`Map`** are the home's, absolute, shared by
  every repo; `none` when there are none.
- **`Blocking`**: the names of the unavailable targets, or `none`.

## Per repo

- **`## <name>`**: the pointer's `<name>` from `## Other Repos`; for the home, the inventory's
  `home.name`. The name is the key everywhere: `## Repository scope` rows, `<repo>:<path>` file
  references and `<repo>@<ref>`.
- **`Role`**: `home`, `target`, `dependency` or `unrelated`. In a `single` workspace the one section is
  `Role: target`, and it supplies the header's shared values too.
- **`Evidence`**: `<source>: <fact>` items separated by `;`. Sources: `registry`, `item`, `code`,
  `map`, `scope`, `decision`. Required on `target` and `dependency`. Code evidence names a module or
  interface, not a line.
- **`Remote`**: the pointer's remote, else the remote found on disk.
- **`Layout`**: `plain` or `bare-clone`, as found on disk; a missing repo takes `bare-clone` when its
  pointer says `Bare-clone layout.`, else `plain`.
- **`Path`**: `<team>/<dir>`: the plain clone, or the bare-clone container.
- **`Checkout`**: `<path> (<branch>)`, the worktree on the default branch: a plain clone itself, or a
  container's worktree. With none there, write `none (worktrees: <paths>)` for a container, or
  `none (on <branch>)` for a plain clone on another branch, and readers use
  `git -C <Path> show <Default branch>:<file>`. A plain clone whose default branch is unknown is its
  own checkout, on its current branch. The home differs: its `Checkout` is the worktree this run
  started in (`home.worktree`), on whatever branch that is, so its shared facts are read where the
  work runs; started from a bare container itself, write `none (container)` and read it at its HEAD.
- **`Worktrees`**: every worktree of a bare-clone container. Left out for a plain clone.
- **`Default branch`**: the inventory's `defaultBranch` (`origin/<name>`, else the container's own
  HEAD branch).
- **`Available`**: `yes`, or `no (<reason>)`, the reason one of:
  - `not on disk` (add `; clone from <remote>` when the pointer names one);
  - `remote differs: <found remote>`, when the path holds another repository;
  - `found at <path>`, when the same remote is checked out elsewhere in the team folder.
- **`Effect`**: only with `Available: no`: `blocks implementation` for a `target`, `evidence gap` for
  a `dependency`, `none` for an `unrelated` repo.
- **`Instructions`**, **`Standards`**, **`ADRs`**: the repo's own files, relative to `Path`'s
  checkout; `none` when there are none.
- **`Commands`**: one line per kind found (`lint`, `typecheck`, `build`, `test`, `single-test`, `e2e`,
  `mutation`), each with its source: a file, `<file>: job <name>`, or `package.json scripts`. The
  working directory is always that repo's `Checkout`.

An unavailable repo carries only `Role`, `Evidence`, `Remote`, `Layout`, `Path`, `Available` and
`Effect`. An `unrelated` repo may omit everything but `Role` and `Available`.

## Writing bindings by hand

A caller may skip this skill and pass bindings it wrote itself, with no factory repo, no marker and
no katana install in any linked repo. The required lines are `Workspace:`, then per repo
`## <name>`, `Role:`, and `Checkout:` or `Path:`; each `target` and `dependency` also needs
`Evidence:`. Every other line is optional, and a reader treats an absent line as unknown and goes on
without it. A skill given bindings reads repos from them only: it never reads `## Other Repos` itself.

```markdown
Workspace: factory

## shop-web
Role: target
Evidence: item: checkout page
Checkout: /work/shop-web

## payments
Role: dependency
Evidence: code: shop-web PaymentsClient charges through payments
Path: /work/payments
```
