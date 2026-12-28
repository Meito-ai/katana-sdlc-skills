# Linear adapter

Tool: Linear MCP (`https://mcp.linear.app/mcp`). Bodies: Markdown. Some clients expose the same operations
under other tool names; match them by purpose and parameters.

## Check

Call `whoami` (returns signed-in user and workspace).

## Epics

Epic label: yes

Epics are issues labelled `Epic`; slices are sub-issues (`parentId`); blockers are native blocking
relations; PRD is `# Spec` in epic body.

## Capabilities

- Conditional update: no (compare `updatedAt`)
- Proposals: unknown
- Idempotent create: unknown
- Labels: incremental (`addLabels`/`removeLabels`); a label must exist first
- Links: parent, blocker, related and duplicate are native; read back for relations added from body links
- Closed children: listed
- Delete: unknown (tools vary by client, and so does what happens to sub-issues)
- Actor: `whoami`
- Merge automation: by default the last linked PR to merge moves the issue to Done. `Refs` skips that; an ID
  in the branch name also links, and whether it overrides `Refs` is unknown. A team turns the move off with
  "no action" under Team settings > Issues > Rules.

## 1. List targets

**Native.** `list_teams`, then `list_projects` (`team`), paging with `cursor` while `hasNextPage`.

## 2. Fetch an item

**Native.** `get_issue` with `includeRelations: true` and `fields` including `parentId`, `labels`, `status`,
`updatedAt`. Comments: `list_comments` (`issueId`). Children: `list_issues` (`parentId`). Page both with
`cursor`.

## 3. Search

**Native, with fallback:** epics identified by `Epic` label. `list_issues` with `query`, `team`, `project`
(or `label: Epic`), `limit` <= 250, paged via `cursor`. Filter open items by `statusType` not in
completed/canceled/duplicate.

## 4. Create an item

**Native.** `save_issue` (no `id`): `team`, `project`, `title`, `description`, `labels`, `parentId`,
`relatedTo`, `blockedBy`, `duplicateOf` in one call; omit `state` for team default.

## 5. Update an item

**Native.** `save_issue` (`id`): `title`, `description` or `patch` (unique anchors), `addLabels` /
`removeLabels` (incremental only — **never** pass `labels`, which overwrites the full label set and
drops unrelated, type, and readiness labels), `relatedTo`, `blockedBy`, `parentId`. Omit unchanged
fields so existing labels, types, parents, and relations stay intact.

## 6. Comment

**Native.** `save_comment` (`issueId`, `body`).

## 7. Labels

**Native.** List: `list_issue_labels` (`team`). Create: `save_issue_label` (`name`, `description`, optional
`team` for team-scoped).

## 8. Epic PRD

**Native.** `# Spec` section in epic body after card (no `Spec:`/`Card:`, no attached document). Read from
`get_issue`; attach via `description` ([Create](../SKILL.md#4-create-an-item)/[Update](../SKILL.md#5-update-an-item));
patch via `save_issue` `patch` anchored inside `# Spec`.

## 9. Close as duplicate

**Native.** `save_issue` with `id` and `duplicateOf: <original id>` (moves to duplicate state and links).

## 10. Frontier

**Native.** `list_issues` (`parentId: <epic>`), drop completed/canceled/duplicate, call `get_issue`
(`includeRelations: true`) on each, and keep items whose blockers are all completed or canceled.

## 11. PR link

**Native.** With GitHub/GitLab integration: `Closes <ID>` for the PR completing an item (closing `yes`;
auto-closes on merge on GitHub, or GitLab >= 15.6 reachable from Linear); `Refs <ID>` for shared work
across multiple PRs (closing `no`; links without auto-closing).

## 12. Move an item

**Native, with fallback:** no `Board:` line; the board is the team workflow. On `States: none` or an
unmapped state, leave the item untouched and report it. Otherwise verify the mapped `States:` value
against `list_issue_statuses` for the item's own team (from `get_issue`), then call `save_issue` with
`id` and `state` only (never `labels`, `parentId`, or relations — preserving unrelated labels, types,
parents, blockers, and readiness labels). Linear MCP exposes no conditional state guard; read the item
back via `get_issue` to verify `status` matches the target and labels/relations survived, and report
any transition failure or observed conflict. Linear MCP exposes no explicit column-position field;
report column placement unavailable so the numbering fallback applies. A state the item's own team
lacks leaves state unchanged and reports it.
