---
"katana-sdlc-skills": patch
---

`setup-katana-skills` now offers three ways to verify a tracker connection, built-in or custom, once you pick the backlog, board and state mappings, and later through **Verify access** in `/setup-katana-skills tracker`:

- **Skip** makes no calls and saves the configuration unverified when its documented support covers the required operations. Flows still check access before they use the tracker.
- **Read-only** checks access, lists targets and reads issues, labels and workflow states, writing nothing.
- **End-to-end** lists the writes and their possible notifications, webhooks and automation, then asks you to choose a destination (a sandbox when there is one) and approve. It works only on test issues titled `[katana verification]` and a test label of its own. Afterwards it deletes or closes the issues, deletes the label where the tracker allows it, and links anything left behind.

The report marks each of the 12 operations verified, documented but untested, failed or unsupported. On failure you can retry, fix the connection and continue, save unverified when eligible, or cancel. A failed check never replaces your current configuration. `issue-tracker` documents the procedure in its new `verify.md`.
