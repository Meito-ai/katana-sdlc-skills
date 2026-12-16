---
"katana-sdlc-skills": patch
---

`verify-change` escapes literal pipes in every report table cell, not only in check commands, so quoted output such as `Orders: 2 | Paid: 1` in an evidence row no longer splits the row and drops its evidence file.
