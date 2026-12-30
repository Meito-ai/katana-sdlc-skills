# Resuming

Applies when the input tracker item already has `## Triage notes` comments:

1. If no non-agent reply exists after the latest `## Triage notes` (ignoring `## Triage notes` and
   `Original before bug-intake` comments): when the latest triage notes were `**Reproduction:** not run`,
   proceed from step 3 to retry reproduction; otherwise stop and report there is no reply yet without
   posting anything.
2. If a reply confirms the behaviour is intended, close as `wontfix` per
   [inquiry.md](inquiry.md#an-answer-says-it-is-intended).
3. Carry forward all prior established facts and incorporate new replies (keep only still-open
   questions). If a reply from a named person grants a valid go-ahead
   ([Go-ahead rule](SKILL.md#go-ahead-rule)), record it. When a reply rules out a noted duplicate, exclude
   that issue from the matches of steps 3 and 7.
4. With a valid go-ahead and no new reproduction details, carry the prior `## Triage notes` (or
   `## Current behaviour`) as the reproduction record, run step 3, and go straight to step 5
   (skipping reproduction; update via **Update an item**). Otherwise rerun from step 3 through step
   4: post any remaining gaps as new notes (**Comment**); if reproduced, rewrite via step 5
   (incrementally removing `needs-info` and adding `ready-for-agent` via **Update an item** only when
   eligible with no remaining waiting gates such as `needs-ui-design`, preserving unrelated labels).
