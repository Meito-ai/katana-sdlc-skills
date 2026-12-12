# Resuming

Applies when the input tracker item already has `## Triage notes` comments:

1. If no non-factory comment exists after the latest `## Triage notes` (ignoring `## Triage notes` and
   `Original before bug-intake` comments): when the latest triage notes were `**Reproduction:** not run`,
   proceed from step 3 to retry reproduction; otherwise end `blocked: no reply yet` and post nothing.
2. If a reply confirms the behaviour is intended, close as `wontfix` per
   [inquiry.md](inquiry.md#an-answer-says-it-is-intended).
3. Read all prior notes and new replies into `decisions` (answered questions become established; keep only
   open ones). If a reply grants a valid go-ahead ([Go-ahead rule](SKILL.md#passing-results)), record it in
   `decisions`.
4. With a valid go-ahead and no new reproduction details, carry the prior `## Triage notes` (or
   `## Current behaviour`) as `reproduction`, run step 3, and go straight to step 5 (skipping reproduction;
   rewrite via **Update an item** per the [Go-ahead rule](SKILL.md#passing-results)). Otherwise rerun from
   step 3 through step 4: post any remaining gaps as new notes (**Comment**); if reproduced, rewrite via
   step 5 (`needs-info` -> `ready-for-agent` via **Update an item**).
