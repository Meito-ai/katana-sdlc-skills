---
"katana-sdlc-skills": patch
---

`setup-katana-skills` now connects a custom tracker by discovery instead of a written description:

- Choose **Other** and connect the tracker's MCP server, point setup at its HTTP API documentation and base URL, or both. Setup reads the tools and documentation first and asks only about what they leave open.
- A compatibility report maps all 12 tracker operations to native support, a fallback, missing, or documented but untested. When a required operation is missing, setup explains the gap and offers to save an inactive draft, and your current settings stay.
- Setup previews the generated Markdown adapter and its path (for example `docs/agents/trackers/orbit.md`) before writing it. Credentials are referenced by source name only.
- **Refresh adapter** rediscovers the tracker and shows a diff that keeps your manual edits and lists conflicts. A refresh that finds a required operation missing is refused, and the current adapter stays.

`issue-tracker` documents the custom adapter format, including connections, credential sources and each operation's connection, in its new `custom.md`.
