# The `katana-pr-snapshot/1` format

One JSON object describing one PR or GitLab merge request as its code host showed it at one moment.
Any caller may write one; `scripts/signals.mjs` rejects a file that departs from it. Fields not listed
here are ignored.

| Field | Holds |
|---|---|
| `format` | `"katana-pr-snapshot/1"` |
| `host` | `"github"` or `"gitlab"` |
| `observedAt` | when the host was read, ISO 8601 |
| `pr` | `url`, `number`, `repo`, `title`, `state` (`open`, `merged` or `closed`), `draft`, `author` and `body` |
| `base` | `ref` (the target branch) and `sha` (its tip when read, or `null`) |
| `head` | `ref`, `sha` (or `null` when unread) and `committedAt` of the head commit |
| `commits` | `{sha, subject, author, committedAt}` from oldest to newest |
| `checks` | `status` and `items`, below |
| `merge` | `state`, `behindBase`, `approval`, `methods` and `detail`, below |
| `feedback` | comments, reviews and review comments, below |
| `linked` | rows of the PR's `## Work item` section: `{repo, url, branch, base, head, self}` |
| `gaps` | `{what, reason}` for each part the writer could not read |

**`checks.status`** is `reported` (items follow), `awaiting` (checks are configured but none has
reported for the head yet), `none-configured` (confirmed: no check is required and nothing configured
runs on a PR, such as a repo whose workflows trigger only on other events) or
`unavailable` (with `checks.reason`). Each item is `{name, state, revision, required, url, log}`:
`state` is `pending`, `pass`, `fail`, `cancelled`, `skipped` or `neutral`, `revision` the commit it ran
on, `required` true, false or `null` when unknown, and `log` the tail of a failing job's log.

**`merge.state`** is `computing` (the host has not finished), `mergeable`, `conflict`,
`update-required` (the host requires the base to be merged in first), `blocked` (another rule, such as
approvals or checks, holds the merge) or `unknown`. `behindBase` is true when the base has commits the
head lacks, false when it has none, `null` when unread. `approval` holds `outstanding` (true, false or
`null`) and any counts the host gave; `methods` lists the merge methods the host allows, or `null`;
`detail` is the host's own status words.

**`feedback`** items are `{id, kind, author: {login, type}, revision, resolved, outdated, path, line,
body, url, createdAt}`. `id` is the host's id, prefixed by its kind; `kind` is `comment`, `review` or
`review-comment`; `author.type` is `bot` or `human`; `revision` is the commit the item was raised on,
or `null` when the host does not pin one (an item without one is compared by `createdAt` with the head
commit's `committedAt`). `resolved` and `outdated` are true, false or `null` when the host says
nothing.

**`gaps`**: a gap whose `what` starts with `log`, `policy` or `detail` only limits the evidence. Any
other gap, such as one about checks or feedback, leaves the assessment `incomplete`.
