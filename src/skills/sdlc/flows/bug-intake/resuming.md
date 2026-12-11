# Resuming

Applies when the input tracker item already has `## Triage notes` comments:

1. If no non-factory comment exists after the latest `## Triage notes` (ignoring `## Triage notes` and
   `Original before bug-intake` comments), end `blocked: no reply yet` and post nothing.
2. If a reply confirms the behaviour is intended, close as `wontfix` per
   [inquiry.md](inquiry.md#an-answer-says-it-is-intended).
3. Otherwise read all prior notes and new replies into `decisions` (answered questions become established;
   keep only open ones) and rerun from step 3. Post any remaining gaps as new notes (**Comment**); if
   reproduced, rewrite via step 5 (`needs-info` -> `ready-for-agent` via **Update an item**).
