# Duplicate matches

Applies to step 2's initial **Search**, handed over or run here, and to step 8's fresh ones (the chosen
target, else `Backlog:`, else all targets; read **every page** via the adapter's pagination). Skip the item
itself when refining in place, and a match the user already settled unless it has changed.

- **Duplicate** (open item tracking the same work by domain concept): the original was only discovered, so
  it stays read-only until the user agrees.
  1. Show both links and ask once to **Comment** the input text (or settled summary in step 8) on the
     original and, for a tracker item, **Close as duplicate** against it (free text has nothing to close).
  2. On yes, write exactly that. Otherwise, or with nobody to ask, write nothing. If the user says it is
     different work, record that and carry on with the flow instead of stopping.
  3. Stop and report links (to refine the original, run this flow on its id).
- **Overlap (not duplicate)**:
  - *Step 2*: queue as a round-1 grilling question recommending one of **Refine it instead**
    ([refining.md](refining.md)), **Link as related** (written in step 8), or **Carry on**.
  - *Step 8*: ask at once in [interview.md](interview.md) format with the same three options:
    **Refine it instead** ([refining.md](refining.md)), **Link as related** (included in the
    preview and written once `Approve publication?` is answered yes), or **Carry on**. After approval,
    **Carry on** keeps the approval; the other two return to the preview.
- **Candidate parent epic** (step 2): queue as a round-1 grilling question (file under it, or none).
