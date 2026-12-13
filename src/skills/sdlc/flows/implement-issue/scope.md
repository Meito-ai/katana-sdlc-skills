# Scope at pickup

Applies at the start of step 3, before any branch logic, when `AGENTS.md` carries the
`<!-- factory-repo:start -->` marker. [SKILL.md](SKILL.md) bindings apply. A single-repo pickup skips it.

1. **Resolve.** Run `resolve-workspace` with `item` (the issue), `scope` (the issue's
   `## Repository scope`, else the epic PRD's) and `decisions`, and keep its bindings as `workspace`.
   On `decision needed`, take that question to [the design gate](design-gate.md#scope-change).
   When the bindings' `Blocking:` line names a repo, a target is unavailable (`Effect: blocks
   implementation`): stop before any branch with `blocked: target <name> unavailable (<its Available
   reason>)`. A dependency marked `Effect: evidence gap` does not stop the run: name it in the report.
2. **Check the drafted scope.** When the issue sits under an epic whose PRD carries the section, write
   both to a temporary directory outside the repo (`mktemp -d`) and run
   `node <skill-dir>/scripts/scope.mjs check --from <tmp>/prd.md --to <tmp>/issue.md --slice`.
   Exit 1 lists what drafting lost: `noSection`, `lostAdrs`, or `roleChanges` without `scope:` or
   `decision:` evidence. Restore each from the PRD in the revision below. Exit 2 names the malformed
   section: rewrite it as a `Home: <name>` line and a `| Repo | Role | Evidence | ADRs |` table, one
   row per `target` or `dependency`, evidence as `<source>: <fact>` items joined by `;` and ADRs as
   `<id> (<owning repo>)` or `none`; the script's message names the faulty row. Remove the directory.
3. **Revise.** Compare the bindings' roles with the issue's section:
   - **A new dependency** (a repo the bindings mark `dependency` with `registry:`, `code:` or `map:`
     evidence that the section lacks) is a fact: add its row, evidence and ADRs to the section.
   - **A new or dropped target** is a decision: take it to [the design gate](design-gate.md#scope-change).
   Save the revised issue (**Comment** `Original before implement-issue, <date>` with the original body,
   then **Update an item**; offline, keep it in context for the PR), rerun the check until it exits 0,
   and only then choose the branch.

Pass `workspace` to `draft-design` in step 5. Steps 3 onwards branch, build, check and open the PR in
the current repo only; other repos' checkouts stay untouched.
