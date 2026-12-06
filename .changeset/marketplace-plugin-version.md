---
"katana-sdlc-skills": patch
---

The `katana` marketplace now declares each skill's `version`, so installing or upgrading a skill with `apm install <skill>@katana` after a release no longer fails with "ref changed … This may indicate a ref swap attack". Nothing to do once this release is out. If an earlier upgrade hit that error, `apm install <skill>@katana --accept-ref-change` accepts the new release once.
