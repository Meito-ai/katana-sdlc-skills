---
"katana-sdlc-skills": patch
---

`issue-tracker` now protects shared backlogs, with shipped and custom adapters alike:

- Issues an agent only discovers (through search, WSJF, comments or duplicate checks) stay read-only until you approve the change. `build-up-spec`, `bug-intake` and `intake` now ask before commenting on or closing a duplicate, and WSJF anchor scores need your approval. Unattended, `bug-intake` and `intake` note the possible duplicate on the reported issue, mark it `needs-info` and leave the original alone.
- Every write ends as verified, pending, unknown or failed. An agent checks the live state before retrying, so a lost response no longer creates duplicates.
- When the connection drops, the agent stops and returns the full unpublished text. An adapter marked `Connections: MCP only` never falls back to HTTP.
- Adapters can carry a `## Capabilities` section. Existing custom adapters keep working; run `/setup-katana-skills tracker` and pick **Refresh adapter** to add it.
- End-to-end verification offers close-only, safe deletion or manual cleanup, can resume after an interruption, and skips items other people changed or added to.
