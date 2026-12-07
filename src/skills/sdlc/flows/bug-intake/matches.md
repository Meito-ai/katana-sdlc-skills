# Matches

Read this when step 3 finds a duplicate, or `survey-area`'s `## Already works` names code or a test
that already produces the expected behaviour. Nobody is asked.

- A **duplicate** is an open issue that tracks the same bug, judged by the domain concept, not by the
  wording. In this order:
  1. Comment on the original with the report's text (**Comment**).
  2. For a tracker item, close the report as the original's duplicate (**Close as duplicate**), which
     records the relation. A report left open is triaged again by each later run, and each pass adds a
     comment. Free text has nothing to close.
  3. Stop, reporting the links of the original and of the closed report.

  To refine the original instead, run this flow on its id.
- **Already works**: no stop and no write; the match stays in the area notes, which `reproduce-bug` reads. Carry on to the reproduction, which settles it: `confirmed`
  means the report holds despite the match, and `failed` names the match in the spec gate's question.
