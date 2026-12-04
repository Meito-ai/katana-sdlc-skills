# Matches

Read this when step 3 finds a duplicate, or `survey-area`'s `## Already works` names code or a test
that already produces the expected behaviour.

Show every match, with where `survey-area` looked, and let the user pick; append each pick to the
decisions file.

- For a **duplicate**: **refine it** (it becomes the item updated in place), **link it** as related
  (written in step 7), **mark the report as its duplicate**, or **carry on**. Marking ends the run: for
  a tracker item, preview it and, on the user's yes, close the report as a duplicate (**Close as
  duplicate**).
- For behaviour that **already works**: **close the report as working**, or **carry on**, since the
  report may describe a case the match misses. Closing ends the run: for a tracker item, preview a
  comment naming the passing test or code path, and post it on the user's yes (**Comment**).
