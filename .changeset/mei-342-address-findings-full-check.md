---
"katana-sdlc-skills": patch
---

`address-findings` now runs each applicable supplied `checks` command in full against the uncommitted fix before staging or committing, rather than running only tests before committing or relying on a post-commit check. Failed checks keep that fix uncommitted and follow the existing retry and escalation rules while unrelated passing groups proceed; callers that supply no `checks` keep the existing unchecked-commit behavior.
