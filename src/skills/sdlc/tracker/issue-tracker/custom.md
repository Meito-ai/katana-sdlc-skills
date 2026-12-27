# Custom adapters

Read this to connect a tracker no shipped adapter covers, or to refresh a host adapter: one Markdown file
in the [Adapter file](SKILL.md#adapter-file) shape that agents follow as instructions, with no SDK, script
or plugin.

## Connections

A tracker connects through an authenticated MCP server, an HTTP API (documentation and base URL), or both;
either alone is enough. Ask which to use. With both, an operation uses MCP when a tool covers it and HTTP
for the gaps, and the adapter names the connection of every operation. Only connections on the adapter's
`Connections:` line are allowed: `MCP only` means no HTTP call, script or other client may stand in for a
missing tool.

Access is the user's: a connected MCP server, environment variables or a credential manager. Record only the
source's name (`ORBIT_TOKEN`, `op://Engineering/Orbit/token`), never its value, in the adapter, previews and
reports. When access is missing, name the server, variable or scope needed and where to get it.

## Discover

Read the MCP server's tool definitions and the API documentation (authentication, pagination, rate and body
limits) before asking. Find in them, where they exist:

- filing targets, and how an item's workflow is selected (by team, project, board or type);
- workflow states and transitions;
- labels or equivalent metadata (tags, types, custom fields);
- issue structure: fields, body format and limit;
- relations: parent and children, blockers, duplicates;
- where a long spec is stored;
- how PR links reach an item;
- each of the [capabilities](#capabilities).

Then ask only what the sources leave open or what is a team convention, one question at a time.

## Compatibility report

Map the selected connections to all 12 operations, one row each:

| Operation | Support | Connection | Notes |
|---|---|---|---|

Support is `native`, `fallback` (the operation's text fallback), `missing`, or `documented, untested`
(in the documentation or tool list, never called). End with what is still untested: verification
([verify.md](verify.md)) calls the tracker.

**Mandatory**: Fetch an item, Search, Create an item, Update an item (closing an item included),
Comment (read and write), and Labels (read and manage labels or equivalent metadata). Judge them
across all connections together.

**Fallbacks** stand in for the rest: List targets -> the user picks the target; parent, children and
blockers -> `Part of` and `Blocked by:` lines in the body; Epic PRD -> a `# Spec` section in the epic
body; Close as duplicate -> a `Duplicate of <id>` comment, then close; PR link -> a textual reference;
Move an item -> labels only (`States: none`).

**Gap**: a mandatory operation that is `missing` blocks activation. Explain the gap and its remedies
(another tool or endpoint, a token scope, a tracker plan or plugin), and offer only an inactive draft: the
file is written but no `Tracker:` line names it. `documented, untested` qualifies for an unverified setup.

## Capabilities

Report each with its source, and record it in the adapter's `## Capabilities`. Write `unknown` when the
sources do not say; never infer one from a similar tracker.

| Capability | Values |
|---|---|
| `Conditional update` | `no`, or the guard (`If-Match`, version field, transition check) |
| `Proposals` | `no`, or how a write waits for approval and is read back |
| `Idempotent create` | `no`, or the key |
| `Labels` | `incremental` or `full set`; whether applying one creates it |
| `Links` | which relations are native, and whether body text creates any |
| `Closed children` | `listed`, `needs <flag>`, or `hidden` |
| `Delete` | `no`, or the call and whether it takes children along |
| `Actor` | the call that names the connection's account |
| `Merge automation` | what closes or moves an item on merge, and how a team turns it off |

## Adapter template

```markdown
# <Tracker> adapter

Tool: <MCP server and/or HTTP API>. Bodies are <format>.
Body limit: <n> characters
Connections: <MCP `<server>`; HTTP `<base URL>`, <auth scheme>; or one of them followed by `only`>
Credentials: <credential source name per connection, never a value>

## Check
<one read call per connection, its success condition, and the missing access to name on failure>

## Epics
Epic label: <yes|no>
<epic, children, blockers and PRD representation>

## Capabilities
<one `<capability>: <value>` line each>

## Workflow
<how to find an item's workflow, list its states, and the transitions a move may take>

## Limitations
<missing and untested operations, rate limits, quirks>

## 1. List targets
**Native.** Connection: MCP. <tool and arguments; pagination>
## 2. Fetch an item
## 3. Search
## 4. Create an item
## 5. Update an item
## 6. Comment
## 7. Labels
## 8. Epic PRD
## 9. Close as duplicate
## 10. Frontier
## 11. PR link
## 12. Move an item
**Native, with fallback:** Connection: HTTP. <request example; fallback>
```

Each operation opens with its support marker and `Connection:`, then its calls: the MCP tool and
arguments, or the HTTP method, path, authentication header and a request example; the response fields
it reads; pagination; errors; and for a fallback the exact text it writes. **Move an item** follows
`## Workflow` for transitions (a `Board:` it needs is named there), uses the guard where there is one, and
orders a batch within a column where the API supports it.

## Refresh

Rediscover as above and rerun the compatibility and capability reports, listing each capability that changed
or is missing. A mandatory operation now `missing` refuses the refresh: show the gap and its remedies, write
nothing and keep the current adapter. Otherwise compare the result with the current file, section by
section. Keep manual edits (anything discovery would not produce) unless discovery contradicts them; list each
contradiction with both versions for the user to decide.
