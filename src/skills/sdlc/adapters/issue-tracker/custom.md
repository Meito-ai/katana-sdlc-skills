# Custom adapters

Read this to connect a tracker no shipped adapter covers, or to refresh a host adapter. A host adapter
is one Markdown file in the [Adapter file](SKILL.md#adapter-file) shape. Agents follow it as
instructions, so it needs no SDK, executable script or new plugin.

## Connections

A tracker connects through an authenticated MCP server, an HTTP API (its documentation and base URL),
or both. Either alone is enough: an API-only tracker needs no MCP server. Ask which connections to use:
a connected MCP server not already a shipped tracker's, the API documentation (a URL or file) and its
base URL, or both. With both, an operation uses MCP when a tool covers it and HTTP for the gaps. The
adapter names the connection of every operation.

Access is the user's: a connected MCP server, environment variables or a credential manager. Record
only the source's name (`ORBIT_TOKEN`, `op://Engineering/Orbit/token`), never its value, and keep
secrets out of the adapter, previews and reports. When access is missing, name what is needed (the
server to connect, the variable to set, the scope to grant) and where the user gets it.

## Discover

Read before asking. List the MCP server's tool definitions (names, parameters, descriptions) and read
the API documentation (endpoints, authentication, pagination, rate and body limits). Find in them,
where they exist:

- filing targets, and how an item's workflow is selected (by team, project, board or type);
- workflow states and transitions;
- labels or equivalent metadata (tags, types, custom fields);
- issue structure: fields, body format and limit;
- relations: parent and children, blockers, duplicates;
- where a long spec is stored;
- how PR links reach an item.

Then ask only what the sources leave open, or what is a team convention (which label marks an epic,
which state means ready), one question at a time.

## Compatibility report

Map the selected connections to all 12 operations, one row each:

| Operation | Support | Connection | Notes |
|---|---|---|---|

Support is `native`, `fallback` (the operation's text fallback), `missing`, or `documented, untested`
(in the documentation or tool list, never called). End with what is still untested: verification
([verify.md](verify.md)) calls the tracker.

**Mandatory**: Fetch an item, Search, Create an item, Update an item (closing an item included),
Comment (read and write), and Labels (read and manage labels or equivalent metadata). Judge them
across all connections together: an operation one connection lacks, another may cover.

**Fallbacks** stand in for the rest: List targets -> the user picks the target; parent, children and
blockers -> `Part of` and `Blocked by:` lines in the body; Epic PRD -> a `# Spec` section in the epic
body; Close as duplicate -> a `Duplicate of <id>` comment, then close; PR link -> a textual reference;
Move an item -> labels only (`States: none`).

**Gap**: a mandatory operation that is `missing` blocks activation. Explain the gap and its remedies
(another MCP tool, an API endpoint, a token scope, a tracker plan or plugin), and offer only an
inactive draft: the adapter file is written but no `Tracker:` line names it, so the active
configuration stays. A mandatory operation that is `documented, untested` qualifies for an unverified
setup.

## Adapter template

```markdown
# <Tracker> adapter

Tool: <MCP server and/or HTTP API>. Bodies are <format>.
Body limit: <n> characters
Connections: MCP `<server>`; HTTP `<base URL>`, <auth scheme>
Credentials: <credential source name per connection, never a value>

## Check
<one read call per connection, its success condition, and the missing access to name on failure>

## Epics
Epic label: <yes|no>
<epic, children, blockers and PRD representation>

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
`## Workflow` for transitions (a `Board:` it needs is named there), preserves non-workflow labels, uses a
conditional write where supported (ETag/`If-Match`, version or expected-state guard), reads the item
back to verify the target state and report any observed conflict, and optionally orders a batch within a
column when the API/MCP supports explicit positioning (otherwise reporting placement unavailable for the
numbering fallback).

## Refresh

Rediscover as above and rerun the compatibility report. A mandatory operation now `missing` refuses the
refresh: show the gap and its remedies, write nothing and keep the current adapter. Otherwise compare
the result with the current file, section by section. Keep manual
edits (anything discovery would not produce: added notes, changed calls, chosen fallbacks) unless
discovery contradicts them. List each contradiction as a conflict with both versions for the user to
decide.
