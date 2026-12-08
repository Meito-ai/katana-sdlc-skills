# A design-deferred run

Read this when the user leaves the design to the engineer, or says they are the product owner. A
**design-deferred run** has a product owner leave the design (modules, interfaces, contracts and testing
seams) to the engineer who will refine the item later.

**Deciding it** in step 1:

- **Deferred** when the user says so in their own words ("design is for the engineer").
- **Asked in grilling's first round** when the user says they are the product owner but not who
  designs: _shape the design now, or defer it to the engineer?_ Until it is answered, step 4 holds the
  Interfaces branch back.
- **Not deferred** otherwise, and for a tracker item labelled `needs-tech-design`, which is the engineer's
  turn, unless the user defers again. Every step then runs as written.

**What changes** in a deferred run:

- Step 4 skips the Interfaces branch and asks no formal-model question: the engineer grills both when
  refining the item.
- Step 5 passes `deferred` set to `yes` and no `design` port. The drafting skill writes the design
  placeholders and drafts no formal model.
- Step 8 labels the item `needs-tech-design` rather than `ready-for-agent`, and ends the run with the
  command the engineer runs next: `/build-up-spec <item id>`.
