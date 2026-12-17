# Linear adapter

Tool: Linear MCP (`https://mcp.linear.app/mcp`). Bodies: Markdown.

## Check

Call `whoami` (returns signed-in user and workspace).

## Epics

Epic label: yes

Epics are issues labelled `Epic`; slices are sub-issues (`parentId`); blockers are native blocking
relations; PRD is `# Spec` in epic body.

## 1. List targets

**Native.** `list_teams`, then `list_projects` (`team`), paging with `cursor` while `hasNextPage`.

## 2. Fetch an item

**Native.** `get_issue` with `includeRelations: true` and `fields` including `parentId`, `labels`, `status`.
Comments: `list_comments` (`issueId`). Children: `list_issues` (`parentId`).

## 3. Search

**Native, with fallback:** epics identified by `Epic` label. `list_issues` with `query`, `team`, `project`
(or `label: Epic`), `limit` <= 250, paged via `cursor`. Filter open items by `statusType` not in
completed/canceled/duplicate.

## 4. Create an item

**Native.** `save_issue` (no `id`): `team`, `project`, `title`, `description`, `labels`, `parentId`,
`relatedTo`, `blockedBy`, `duplicateOf` in one call; omit `state` for team default.

## 5. Update an item

**Native.** `save_issue` (`id`): `title`, `description` or `patch` (unique anchors), `addLabels` /
`removeLabels` (never `labels`), `relatedTo`, `blockedBy`, `parentId`.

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

**Native.** With GitHub/GitLab integration: `Closes <ID>` auto-closes on merge (GitHub, or GitLab >= 15.6
reachable from Linear); `Refs <ID>` links without closing, the text for closing `no`.

## 12. Move an item

**Native, with fallback:** no `Board:` line; the board is the team workflow. Verify the mapped `States:`
value against `list_issue_statuses` for the item's own team (from `get_issue`), then call `save_issue`
(`id`, `state` only — preserving all labels). Linear MCP exposes no conditional state guard; read the item
back via `get_issue` to verify `status` matches the target and report any observed conflict. Linear MCP
exposes no explicit column-position field; report column placement unavailable so the numbering fallback
applies. Unmapped, or a state the item's own team lacks, leaves state unchanged and reports it.
