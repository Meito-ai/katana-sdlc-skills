# Workspace bindings

The format `resolve-workspace` returns (and callers can also supply directly). Markdown with
`Key: value` lines: a header, then one `## <name>` section per repo, the home first.

```markdown
Workspace: factory
Team folder: /abs/team
Fetched: no
Knowledge base: /abs/team/factory/main/docs
Standards: /abs/team/factory/main/AGENTS.md, /abs/team/factory/main/docs/CODING_STANDARDS.md
ADRs: /abs/team/factory/main/docs/architecture/adr/0007-api-versioning.md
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
ADRs: docs/architecture/adr/0003-state-management.md
Commands:
- lint: `npm run lint` (package.json scripts)
- typecheck: `npx tsc --noEmit` (.github/workflows/ci.yml: job check)
- test: `npm test` (AGENTS.md)
- single-test: `npx vitest run <file>` (AGENTS.md)

## payments
Role: dependency
Evidence: code: orders-api PaymentsClient charges through payments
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

- **`Workspace`**: `factory` or `single`, from `home.workspace`.
- **`Team folder`**: `teamFolder` from the inventory.
- **`Fetched`**: `no` (read-only; a caller that fetched first writes `yes`).
- **`Knowledge base`**, **`Standards`**, and **`ADRs`**: the home's absolute shared paths (`none`
  if absent).
- **`Blocking`**: unavailable targets, or `none`.

## Per repo

- **`## <name>`**: the pointer's `<name>` from `## Other Repos` (or `home.name` for the home).
- **`Role`**: `home`, `target`, `dependency`, or `unrelated`. In a `single` workspace, the one repo
  is `Role: target`.
- **`Evidence`**: `<source>: <fact>` items separated by `;` (`registry`, `item`, `code`, `scope`,
  `decision`). Required on `target` and `dependency`.
- **`Remote`**: the pointer's remote, else the remote found on disk.
- **`Layout`**: `plain` or `bare-clone`.
- **`Path`**: `<team>/<dir>` (plain clone or bare-clone container).
- **`Checkout`**: `<path> (<branch>)` on the default branch, `none (worktrees: <paths>)`, or
  `none (on <branch>)`. For the home, the worktree this run started in (`none (container)` if
  started from a bare container).
- **`Worktrees`**: every worktree of a bare-clone container (omitted for plain clones).
- **`Default branch`**: `defaultBranch` (`origin/<name>`, else container HEAD branch).
- **`Available`**: `yes`, or `no (<reason>)`: `not on disk` (with `; clone from <remote>`),
  `remote differs: <found remote>`, or `found at <path>`.
- **`Effect`**: only with `Available: no`: `blocks implementation` (`target`), `evidence gap`
  (`dependency`), or `none` (`unrelated`).
- **`Instructions`**, **`Standards`**, **`ADRs`**: repo-relative paths (`none` if absent).
- **`Commands`**: one line per kind found (`lint`, `typecheck`, `build`, `test`, `single-test`,
  `e2e`) with its source.
