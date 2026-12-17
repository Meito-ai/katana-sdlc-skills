# Shared contracts

Read when reviewing a change that touches an interface another repository uses or supplies, or
when `contracts` is passed. Check versioned APIs, schemas, formats and build or deployment interfaces
where they cross repository boundaries. Use supplied refs or refs identified in dependency pins,
source and documented integration configurations. Inspect the provider and each affected consumer at
those refs including their compatibility tests, and record the resolved commits. Use read-only
access or an isolated checkout for external refs. Missing access, an unresolved target ref or unknown
affected consumers belong in coverage as gaps.

Compare what the changed side requires with what the pinned counterpart actually supplies or
accepts. A confirmed incompatibility gets an Important finding with the changed location, both refs
and the incompatible behavior. An unverified suspicion gets a coverage gap with the reason. On
re-review inspect the affected contracts against the current SHAs and retry unavailable refs.

## Coverage report

Start with `Commit: <full SHA of reviewed HEAD>`. Follow with `## Spec`, `## Standards`,
`## Correctness` and `## Security`. Under each, name what was examined, or why the axis was
skipped. Name things by what they are, not by category: the criteria by number (Spec), each
standards file and the rules applied (Standards), the code paths and contracts (Correctness), and
the entry points, inputs and trust boundaries (Security). Every section then has its own `Gaps:`
line naming what could not be examined, such as unrecorded mutation results, or `Gaps: none`. List
each confirmed finding ID and its location (qualified by repo across repos), or state that there
were no confirmed findings. Give every affected contract/counterpart a row under `## Cross-repo`.
Use the full counterpart name and intended ref even if inaccessible, or identify what could not be
resolved. Write `Cross-repo: none applicable` when the diff has no shared contract.

Give each pass's validator count on a line of its own holding only the label and the number:
`Validator dispatches: <n>` for this pass and, in a reconcile, `Preliminary validator dispatches: <n>`.
Put any breakdown on other lines. A count written only inside a sentence is not reported.

Example cross-repo section:

```
Commit: <full SHA>

## Cross-repo
| Contract | Result | Where |
|---|---|---|
| <contract> · <repo>@<ref> | checked | <resolved SHA and observations> |
| <contract> · <repo>@<ref> | fail | <resolved SHA and confirmed incompatibility> |
| <contract> · <repo>@<ref> | gap | <why this counterpart could not be checked> |
```

Escape literal pipes within cells as `\|`.
