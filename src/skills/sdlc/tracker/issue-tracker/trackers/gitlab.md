# GitLab adapter

Tool: `glab` >= 1.128 (+ `glab api` REST/GraphQL). Bodies: GitLab Flavored Markdown. Tier from `Tracker:`:
`gitlab (free)` or `gitlab (premium)` (Premium/Ultimate). Target: `group/project` (pass `-R <group/project>`
on project calls; Premium epics live in `<group>`). Escape `'` as `'\''`; in PowerShell double `'`, `‘` and `’`.
Body limit: 1000000 characters

## Check

`glab auth status` exits 0. On Premium, also verify `glab work-items list --type epic -g <group>`
(`work-items` is experimental; check `--help` if a flag fails).

## Epics

Epic label: yes (free), no (premium)

- **Free**: issue labelled `Epic`; slices linked `relates_to` + `Part of #<epic>` line; blockers via
  `Blocked by: #<n>, …`.
- **Premium**: group `Epic` work item (native type); child issues; `blocks` links.

Both store the PRD as a `# Spec` section in the epic description.

## Capabilities

- Conditional update: no (compare `updated_at`)
- Proposals: no
- Idempotent create: unknown
- Labels: incremental; scoped labels replace each other
- Links: `relates_to` is native; parent and blockers are native on Premium, body text on Free
- Closed children: needs `--all` on `glab issue list`
- Delete: `glab issue delete <iid>` (permanent; effect on children unknown)
- Actor: `glab api user`
- Merge automation: a closing pattern in the MR description or a commit closes the issue on merge to the
  default branch, unless Settings > Repository > Branch defaults clears "Auto-close referenced issues on
  default branch".

## 1. List targets

**Native.** `glab repo list -g <group> -G --output json` or `glab repo list --member --output json`.

## 2. Fetch an item

**Native, with fallback:** Free reads `Part of`/`Blocked by:` lines; both read `# Spec`.
`glab issue view <iid> --comments --output json` (`--per-page 100 --page <n>`); links via `glab api projects/:id/issues/<iid>/links`
(`relates_to`, `blocks`, `is_blocked_by`). Premium hierarchy via GraphQL `WorkItemWidgetHierarchy { parent children }`.

## 3. Search

**Native, with fallback:** Free epics use `Epic` label. Terms:
`glab issue list --search '<terms>' --in title,description --output json`. Epics: `-l Epic` (Free) or
`glab work-items list --type epic -g <group>` (Premium). Open issues: `--per-page 100 --output json`, paged.

## 4. Create an item

**Native, with fallback:** Free adds `relates_to` + `Part of #<epic>` and `Blocked by:` lines after `Epic:`;
duplicate via Create then [Close as duplicate](#9-close-as-duplicate).
`glab issue create -t '<title>' --description-file '<file>' -l <label,…> -y` (Premium adds `--epic <id>`),
with `--linked-issues <iid,…> --link-type <relates_to|is_blocked_by>` for one link type (`is_blocked_by` is
Premium; more via Update).
Premium epic: `glab work-items create --type epic -g <group>`.

## 5. Update an item

**Native, with fallback:** whole-body replace: fetch to file (`> '<file>'`), edit; Free adds blockers to `Blocked by:`.
`glab issue update <iid> -t '<title>' --description-file '<file>' -l <add,…> -u <remove,…>`. Links via quick
actions: `glab issue note <iid> -m '/relate #<n>'` (Premium: `/blocked_by #<n>`). Premium epic:
`glab work-items update <iid> -g <group> --description-file '<file>'`.

## 6. Comment

**Native.** `glab api projects/<group%2Fproject>/issues/<iid>/notes -F 'body=@<file>'`, which posts the file's
text (off column 1 if it starts with `/`, which GitLab executes as a quick action).

## 7. Labels

**Native.** List: `glab label list --output json`. Create:
`glab label create --name <name> --color '#<hex>' --description '<description>'`.

## 8. Epic PRD

**Fallback.** `# Spec` section after card (omit `Spec:`/`Card:`); read from description, attach/patch via
Update.

## 9. Close as duplicate

**Native.** `glab issue note <iid> -m '/duplicate #<original>'` (closes and links).

## 10. Frontier

**Native, with fallback:**
- **Free**: `glab issue list --search 'Part of #<epic>' --in description --output json`; keep items whose
  `Blocked by:` entries are all closed.
- **Premium**: open children via hierarchy widget + `glab api projects/:id/issues/<iid>/links`; keep items
  with no open `is_blocked_by` link.

## 11. PR link

**Native, with fallback:** GitLab MR: `Closes #<n>` (`Closes group/project#<n>` cross-project) auto-closes
on merge unless disabled. GitHub PR: `Refs <issue URL>` (manual close). Closing `no`: `Related to
#<n>` (`Related to group/project#<n>` cross-project) on a GitLab MR, `Refs <issue URL>` on a GitHub PR.

## 12. Move an item

**Native, with fallback:** no `Board:` line. `States:` maps to scoped label (`workflow::ready`) or
`opened`/`closed`. Scoped label: check it exists in the item's own project (`glab label list -R <its
project>`), then `glab issue update <iid> -l <label> -u <other labels in scope>`, replacing only other
labels in that scope while preserving all other labels including `ready-for-agent`. Open/close:
`glab issue reopen`/`close <iid>`. `glab issue update` exposes no conditional guard; read the item back
via `glab issue view <iid> --output json` to verify the target label or state holds and report any
observed conflict. `glab` exposes no board column-position command; report column placement unavailable
so the numbering fallback applies. Unmapped, or a label the item's own project lacks, leaves state
unchanged and reports it.
