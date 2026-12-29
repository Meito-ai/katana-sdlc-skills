# Multi-repo and spec-graph execution

Read this when running in a factory repo (`<!-- factory-repo:start -->` in `AGENTS.md`), implementing a whole spec with a child-ticket dependency graph, or building an epic whole across repos.

## Workspace and branches

1. In a factory repo, run `resolve-workspace` to map target repos, unchanged dependencies, local checkouts, standards, ADRs, and commands. Follow each repo's own rules and test commands.
2. Create or reuse one integration branch per changed repository.
3. When implementing a spec graph, check each child ticket against `check-ready` (respecting `label-map`) before moving it to mapped `in-progress` or coding on it. Skip and report blocked or not-ready tickets (missing info, incomplete spec, `needs-ui-design`, unresolved blockers) without moving or editing them, while continuing and parallelizing independent ready frontier tickets when practical. Give each worker a temporary worktree based on that repo's integration branch, sharing ticket, spec, and commit pointers rather than duplicating context.
4. Integrate prerequisites onto the integration branch before starting dependent tickets, resolving conflicts carefully. Remove only agent-created temporary worktrees after their commits are safely integrated.
5. An epic built whole gets no tickets: order the requirements left to build by dependency (a service before its client), parallelize independent ones the same way, and end with one integration branch and one PR per changed repo.

## Shared vs local ADRs

- Record **shared** architectural decisions (cross-repo contracts, shared auth/data boundaries, platform conventions) as ADRs in the **factory repo** (repo convention or `docs/architecture/adr/`).
- Record **local** architectural decisions in the owning repository.
- Link existing ADRs instead of duplicating settled decisions.

## Integrated verification and review

- After integrating all tickets or requirements, run each changed repo's full check suite and exercise the **combined behavior across repositories** (e.g., service + client integration tests or runbooks) so producer/consumer mismatches surface before review.
- Pass the integrated diff and cross-repo contracts to `code-review` (and `security-review` when applicable). A worker's review of its own part doesn't cover the combined change, and a new commit in one repo makes the combined review stale for every contract it affects.
- Run the cut pass once, on the integrated change. Tell each worker beforehand that it builds a part.
- Hand all changed repositories together to `open-pr` so it opens and cross-links one PR per changed repo using `issue-tracker`'s **PR link** operation (`closing: no` for shared work so merging one PR cannot close unfinished sibling work) and moves tracked items to mapped `in-review` only once every expected PR is open and non-draft.
