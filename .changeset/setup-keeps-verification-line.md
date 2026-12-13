---
"katana-sdlc-skills": patch
---

`setup-katana-skills` now keeps an existing `Verification:` line, including a custom path or `none`, when it rewrites the Katana block. Before, a rerun dropped it. It offers `create-verification-map` as an optional pick and names `/create-verification-map` in its report without running it.
