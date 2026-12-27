# Jira Cloud adapter

Tool: Atlassian Rovo MCP v2 (`https://mcp.atlassian.com/v2/mcp`). Pass `cloudId` to site calls; reach
secondary tools via `discover` + `execute`. Bodies: Markdown (MCP converts). Data Center/Server unsupported.
Body limit: 32767 characters

## Check

Call `atlassianUserInfo`, then `getAccessibleAtlassianResources`, and retain `cloudId`.

## Epics

Epic label: no

Native `Epic` issue type (no `Epic` label); slices via `parent`; blockers via `Blocks` links; PRD is
`# Spec` in description. Target: project key.

## Capabilities

- Conditional update: moves only (the live transition check); compare `updated` for the rest
- Proposals: unknown
- Idempotent create: unknown
- Labels: full set; applying a new label creates it
- Links: parent, `Blocks`, `Relates` and `Duplicate` are native
- Closed children: listed (JQL without a status filter)
- Delete: no (`delete_jira` tools are off by default; effect on children unknown)
- Actor: `atlassianUserInfo`
- Merge automation: unknown per site; workflow triggers, automation rules and smart commits can move an
  issue, so ask a project admin which are on.

## 1. List targets

**Native.** `listJiraProjects`.

## 2. Fetch an item

**Native, with fallback:** PRD from `# Spec`. `getJiraIssue` (summary, description, status, labels, `updated`,
`parent`, `issuelinks` with linked statuses); comments via `listJiraIssueComments`; children via
`searchJiraIssuesUsingJql` (`parent = <KEY>`). JQL can lag behind writes and there is no direct child list,
so a result without the item after a lost create is an incomplete read: the create stays `unknown`.

## 3. Search

**Native.** `searchJiraIssuesUsingJql` (open = `statusCategory != Done`):
- Terms: `project = <KEY> AND statusCategory != Done AND text ~ "<terms>"`
- Epics: `project = <KEY> AND issuetype = Epic AND statusCategory != Done`
- Open issues: `project = <KEY> AND issuetype != Epic AND statusCategory != Done`

## 4. Create an item

**Native.** `createJiraIssue` (`projectKey`, `issueType`: `Epic`/`Bug`/standard type, `summary`,
`description`, `parent`, `additional_fields: {"labels": [...]}`). First `discover` `createJiraIssue` /
`editJiraIssue` for label support; if unsupported, note in preview and omit. Relations via
`createJiraIssueLink` (`Blocks` with blocker outward, `Relates`, `Duplicate`; verify names with
`listJiraIssueLinkTypes`).

## 5. Update an item

**Native, with fallback:** whole-body replace via fetch + `editJiraIssue` (`summary`, `description`, full
`labels` set: fetch current then add/remove). Relations via `createJiraIssueLink`.

## 6. Comment

**Native.** `addOrEditJiraIssueComment` (shares 32,767-char limit).

## 7. Labels

**Fallback.** No label-create tool; labels exist once applied. List: union over
`searchJiraIssuesUsingJql` (`project = <KEY> AND labels is not EMPTY`). Create: apply on write (note new
label in preview).

## 8. Epic PRD

**Fallback.** `# Spec` section after card (omit `Spec:`/`Card:`; combined body counts toward limit); read
from description, attach/patch via Update.

## 9. Close as duplicate

**Native.** `createJiraIssueLink` (`Duplicate`, duplicate outward) then `transitionJiraIssue` to a Done
status.

## 10. Frontier

**Native.** `searchJiraIssuesUsingJql` (`parent = <EPIC> AND statusCategory != Done`, with `status` and
`issuelinks`); keep children with no inward "is blocked by" link to a non-Done issue.

## 11. PR link

**Native, with fallback:** `<KEY>` in branch name and PR/MR title prefix (`<KEY>: <title>`) links via
GitHub/GitLab Jira integration; merging does not auto-close by default (close manually), so closing
`no` uses the same link.

## 12. Move an item

**Native, with fallback:** no `Board:` line. `getTransitionsForJiraIssue` reads transitions reachable
from the item's own live workflow status (guarding the transition conditionally), then
`transitionJiraIssue` moves to the mapped `States:` target status while preserving all labels. Read back
via `getJiraIssue` to verify `status` matches the target and report any observed conflict (including a
rejected transition). Atlassian Rovo MCP v2 exposes no board column-position or rank tool; report column
placement unavailable so the numbering fallback applies. Unmapped or unreachable transition leaves state
unchanged and reports it.
