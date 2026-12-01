---
"katana-sdlc-skills": patch
---

`setup-katana-skills` now installs what the new `implement-issue` calls.

- Picking `implement-issue` also installs `verify-change`, `review-change` and `address-findings`.
- Picking `address-findings` on its own also installs `review-change`, whose ledger it reads.
- It no longer adds `engineering/code-review` to your `mattpocock/skills` entry.
- It never removes a path your `mattpocock/skills` entry already holds, so a `code-review` you use
  yourself stays.
