# Duplicate matches

Read this when step 2's search finds an item that overlaps the new one, or an open epic that could be
its parent.

- A **duplicate** is an open item that tracks the same work, judged by the domain concept, not by the
  wording. Nobody is asked. In this order:
  1. Comment on the original with the input's text (**Comment**).
  2. For a tracker input, close it as the original's duplicate (**Close as duplicate**), which records
     the relation. An input left open is shaped again by each later run, and each pass adds a comment.
     Free text has nothing to close.
  3. Stop, reporting the links of the original and of the closed input.

  To refine the original instead, run this flow on its id.
- An item that overlaps without tracking the same work becomes a numbered question for grilling's first
  round, with a recommended pick among:
  - **Refine it instead**: it becomes the item refined in place ([refining.md](refining.md)).
  - **Link it as related**: written in step 8.
  - **Carry on**.
- A possible parent becomes a question too: file the item under it, or under none.
