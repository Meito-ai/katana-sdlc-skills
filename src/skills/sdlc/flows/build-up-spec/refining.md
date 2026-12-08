# Refining in place

Read this when the input is a tracker item, or grilling's first round picks an existing item to refine
instead. The run rewrites that item rather than creating a copy: it keeps its identity.

**Read it** in step 1 (**Fetch an item**): its title, description, comments, labels, parent, children
and PRD. Write its text to `<run>/current.md` and its card to `<run>/current-card.md`
(the same text, for `draft-prd` should it become an epic), and its PRD to `<run>/current-prd.md`. Step 5's drafting skill redrafts it from
them.

**What stays.** Comments, assignee, state, cycle and existing relations stay as they are. Labels are only
ever added, except that `needs-tech-design` and `ready-for-agent` replace each other (step 8). An existing
`## WSJF` block is re-scored in step 7.

**A `needs-tech-design` item** is the engineer filling in the design. Step 4 grills the Interfaces branch,
and step 5's drafting skill drafts the seams, the implementation decisions (epic) and the key interfaces
(issue) in place of their design placeholders. The accepted requirements stay unless grilling changes
them, and an epic's PRD is updated in place. When the user has accepted every design section, step 8
removes `needs-tech-design` and gives an issue `ready-for-agent` (or `needs-info`, while its criteria still
hold a placeholder).

**Changing level.**

- **Issue → epic**, when grilling finds more work than one session can hold: mark it an epic the way
  the adapter's `## Epics` says, attach a PRD, and rewrite the description as a card. Existing children
  stay, and `slice-spec` counts them towards coverage before it proposes new slices.
- **Epic → issue**, only when it has no children: its PRD stays (attached, or the `# Spec` section), with its first line changed
  to `Superseded: folded into <issue link> on <date>`. Nothing is deleted.
- An existing epic without a PRD gets one.

**Writing it** in step 8: first post its original title and description as a comment (**Comment**:
`Original before build-up-spec, <date>`), then **Update an item**.
