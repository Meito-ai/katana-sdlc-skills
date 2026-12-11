# Duplicate matches

Applies when step 2 finds an overlapping item or candidate parent epic:

- **Duplicate** (open item tracking the same work by domain concept; do not ask):
  1. **Comment** on original with input text.
  2. For a tracker item, **Close as duplicate** against original (free text has nothing to close).
  3. Stop and report links (to refine the original, run this flow on its id).
- **Overlap (not duplicate)**: queue as round-1 question recommending one of: **Refine it instead**
  ([refining.md](refining.md)), **Link as related** (written in step 8), or **Carry on**.
- **Candidate parent epic**: queue as round-1 question (file under it, or none).
