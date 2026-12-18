---
"katana-sdlc-skills": patch
---

`build-issue`, `address-findings`, `review-change` and `implement-issue` now test related operations together, so a fix that breaks another path fails before re-review:

- `build-issue` records a state rule whenever one operation reads state another writes and correctness depends on order, repetition, interruption or recovery. It names the rule's source, operations, shared state, failure and recovery, sequences and test, and writes sequence tests that check the rule after every step and name the rule, start state and steps when they fail. A change with no such operation says `none` and why, and keeps its ordinary tests. A new `state-rules.mjs check` validates the summary against the commit: sources, test files and names as written (in any language), results and drift since the summary. Every rule's test sits in the owning repo's normal suite; an end-to-end verification scenario never stands in for it.
- `address-findings` groups findings by the rule they break, extends the rule's sequence test, shows it failing at the reviewed code and passing after the fix, and reruns the related sequences, so a regression on a third path spends an attempt in the same cycle. It takes `state-rules` and writes the updated summary to `state-rules-output`.
- `review-change` takes `state-rules`: its reviewers derive each rule from the approved sources and report omitted operations or sequences and tests that reject allowed behaviour. A missing test is Important only with its named rule and a shown coverage gap.
- `implement-issue` hands off, retries and resumes only when the state-rule check passes at the same commit, on one repo and per repo across repos, and passes the newest summary to the build, fix and review steps.
