# GitHub adapter

Tool: `gh` >= 2.94 (sub-issues, blocking links; `--duplicate-of` needs >= 2.88). Bodies: GFM. Pass
`-R <owner/name>` on every call. Escape `'` as `'\''`; in PowerShell double `'`, `‘` and `’`.
Body limit: 65536 characters

## Check

`gh auth status` exits 0 and `gh --version` >= 2.94.

## Epics

Epic label: yes

Epics are issues labelled `Epic`; slices are sub-issues (`--parent`); blockers are native blocked-by links;
PRD is a `# Spec` section in the epic body.

## Capabilities

- Conditional update: no (compare `updatedAt`)
- Proposals: no
- Idempotent create: no
- Labels: incremental; a label must exist first
- Links: parent, blocker and duplicate are native; related is body text
- Closed children: listed (`subIssues` carries `state`)
- Delete: `gh issue delete <n> --yes` (permanent, needs admin; effect on sub-issues unknown)
- Actor: `gh api user --jq .login`
- Merge automation: a closing keyword in the PR description or a commit, or a PR linked under Development,
  closes the issue on merge to the default branch. A repo turns it off by clearing "Auto-close issues with
  merged linked pull requests" in its settings.

## 1. List targets

**Native.** `gh repo list <owner> --no-archived --json nameWithOwner,hasIssuesEnabled` (target: `owner/name`).

## 2. Fetch an item

**Native, with fallback:** `Related:` line for related links; `# Spec` for PRD.
`gh issue view <n> --json title,body,state,stateReason,labels,comments,parent,subIssues,blockedBy,blocking,updatedAt`.

## 3. Search

**Native.** Terms: `gh issue list --state open --search '<terms> in:title,body' --json number,title,labels,body`.
Epics: `--state open --label Epic`. Level list: `--state open --limit 1000 --json number,title,labels,body`
(filter `Epic` label).

## 4. Create an item

**Native, with fallback:** `Related: #<n>, …` at top of body (after `Epic:`); duplicate via Create then
[Close as duplicate](#9-close-as-duplicate).
`gh issue create -t '<title>' -F '<body file>' -l <label,…> --parent <n> --blocked-by <n,…>`.

## 5. Update an item

**Native, with fallback:** whole-body replace: `gh issue view <n> --json body --jq .body > '<body file>'`,
`gh issue edit <n> -F '<body file>'`; related as in Create. `gh issue edit <n> -t '<title>' --add-label <l> --remove-label <l> --parent <n> --add-blocked-by <n>`.

## 6. Comment

**Native.** `gh issue comment <n> -F '<body file>'`.

## 7. Labels

**Native.** List: `gh label list --limit 200 --json name,description`. Create:
`gh label create <name> -d <description>`.

## 8. Epic PRD

**Fallback.** `# Spec` section after card (omit `Spec:`/`Card:`); read from body, attach/patch via Update.

## 9. Close as duplicate

**Native.** `gh issue close <n> --duplicate-of <original>`.

## 10. Frontier

**Native.** Keep `OPEN` sub-issues whose `blockedBy` nodes are all `CLOSED`:

```bash
gh api graphql -F owner=<owner> -F name=<name> -F epic=<n> -f query='
  query($owner: String!, $name: String!, $epic: Int!) {
    repository(owner: $owner, name: $name) { issue(number: $epic) {
      subIssues(first: 100) { nodes { number title state blockedBy(first: 50) { nodes { number state } } } }
    } }
  }'
```

## 11. PR link

**Native, with fallback:** GitHub PR: `Closes #<n>` (`Closes owner/name#<n>` cross-repo) auto-closes on
merge to default branch. GitLab MR: `Refs <issue URL>` (manual close). Closing `no`: `Refs #<n>`
(`Refs owner/name#<n>` cross-repo) on a GitHub PR, `Refs <issue URL>` on a GitLab MR.

## 12. Move an item

**Native, with fallback:** `Board:` names the Project as `<owner>/<number>`; `States:` maps to its
`<field>/<option>` (`ready=Status/Ready`). Resolve the Project id (`gh project view <number> --owner <owner>
--format json --jq .id`) and the field and option ids (`gh project field-list <number> --owner <owner>
--format json`). Find the item's own entry on that Project by the issue's URL (`gh project item-list
<number> --owner <owner> --format json --limit 1000`, matching `content.url`; `gh issue view <n> -R <repo>
--json url` gives the URL of an issue from any repo). An issue from the `Backlog:` repo that is missing
joins with `gh project item-add <number> --owner <owner> --url <url> --format json`, which returns its
item id; an issue from any other repo moves only when already on that Project. Set via `gh project
item-edit --id <item> --project-id <project> --field-id <field> --single-select-option-id <option>`,
which changes only the Project field and preserves all issue labels. `gh project item-edit` exposes no
conditional guard; read the item's field back via `gh project item-list` to verify the option holds and report any observed conflict. For ordered
column placement within a status column, position each batch item via `gh api graphql`
`updateProjectV2ItemPosition` (`projectId`, `itemId`, `afterId`: `null` for the first item, previous
item id for each subsequent item); if `Board:` is unset, the mutation is unavailable or it fails, keep
the moved items and report placement unavailable/failed for the numbering fallback. `Board:` missing, an
item not on the board, or a missing field, option, mapping or `project` scope leaves state unchanged and
reports it.
