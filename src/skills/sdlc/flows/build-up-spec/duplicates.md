# Duplicate matches

Applies to step 2's initial **Search** and step 8's pre-preview **Search** (`Backlog:` target or all
targets; read **every page** via the adapter's pagination). Skip the item itself when refining in place.

- **Duplicate** (open item tracking the same work by domain concept; stop without asking):
  1. **Comment** on original with input text (or settled summary in step 8).
  2. For a tracker item, **Close as duplicate** against original (free text has nothing to close).
  3. Stop and report links (to refine the original, run this flow on its id).
- **Overlap (not duplicate)**:
  - *Step 2*: queue as a round-1 grilling question recommending one of **Refine it instead**
    ([refining.md](refining.md)), **Link as related** (written in step 8), or **Carry on**.
  - *Step 8*: ask before the preview (grilling's numbered format, with options and a recommendation
    worded so "yes" accepts) with the same three options: **Refine it instead**
    ([refining.md](refining.md)), **Link as related** (included in the preview and written on
    _publish_), or **Carry on**.
- **Candidate parent epic** (step 2): queue as a round-1 grilling question (file under it, or none).
