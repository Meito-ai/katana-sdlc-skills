# Multi-repo and spec-graph execution

Read this when running in a factory repo (`<!-- factory-repo:start -->` in `AGENTS.md`) or implementing a whole spec with a child-ticket dependency graph.

## Workspace and branches

1. In a factory repo, run `resolve-workspace` to map target repos, unchanged dependencies, local checkouts, standards, ADRs, and commands. Follow each repo's own rules and test commands.
2. Create or reuse one integration branch per changed repository.
3. When implementing a spec graph, inspect blocking edges and parallelize independent frontier tickets when practical. Give each worker a temporary worktree based on that repo's integration branch, sharing ticket, spec, and commit pointers rather than duplicating context.
4. Integrate prerequisites onto the integration branch before starting dependent tickets, resolving conflicts carefully. Remove only agent-created temporary worktrees after their commits are safely integrated.

## Shared vs local ADRs

- Record **shared** architectural decisions (cross-repo contracts, shared auth/data boundaries, platform conventions) as ADRs in the **factory repo** (repo convention or `docs/architecture/adr/`).
- Record **local** architectural decisions in the owning repository.
- Link existing ADRs instead of duplicating settled decisions.

## Integrated verification and review

- After integrating all tickets, run each changed repo's full check suite and exercise the **combined behavior across repositories** (e.g., service + client integration tests or runbooks) so producer/consumer mismatches surface before review.
- Pass the integrated diff and cross-repo contracts to `code-review` (and `security-review` when applicable).
- Hand all changed repositories together to `open-pr` so it opens and cross-links one PR per changed repo without letting one merge close unfinished sibling work.
