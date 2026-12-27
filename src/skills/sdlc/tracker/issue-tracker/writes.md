# When a write is not verified

Read this when a write awaits approval, loses its response, conflicts or fails, or the connection drops.

| Outcome | You saw | Do |
|---|---|---|
| `pending` | a proposal, draft or approval request instead of the change | report its link; do not resend or start dependent writes; once decided, read the item back (`verified`, or `failed` if rejected) |
| `unknown` | a timeout, dropped response or unclear error after sending | reconcile below before any retry |
| `failed` | a refusal, and the item is unchanged | fix the cause, then retry once or report |
| conflict | the item changed since the version you used | reread, reassess, and ask if the approved change may no longer hold |

## Reconcile an unknown write

- **Create**: look for the item by normalized title in the target and parent, across every page, open and
  closed, created by this connection's account since the attempt. One match: adopt its id and verify it.
  Several: stop and list them. None: search indexes lag, so list the parent's children or recent items
  directly; retry once only when a complete read shows it is absent. With an idempotency key, resend with
  the same key instead.
- **Update, label, relation, move or delete**: read the item. Change present: `verified`. Absent and
  version unchanged: retry once. Anything else is a conflict.
- **Comment**: read all comments for the same text by this account before posting again.

If a read is incomplete or the adapter cannot show closed items, the outcome stays `unknown`: stop, and
say what a person should check.

## Lost connection

1. **Stop** every tracker call in the run. Do not switch to another client, token, browser or HTTP call.
   An adapter's `Connections: MCP only` rules out HTTP even when a token is available.
2. **Explain** what failed and how to recover: the server to reconnect, the sign-in or the missing scope.
3. **Return everything unsaved**: confirmed items with ids and links, then the complete text of each
   unpublished or unconfirmed one (title, body, labels, parent and blockers as fallback lines), marking the
   `unknown` ones.
4. **Resume** only after `## Check` passes: fetch the confirmed items again, reconcile each `unknown` or
   `pending` write, then continue.
