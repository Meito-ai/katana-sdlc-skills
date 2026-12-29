# Publishing a designer-approved UX handoff

Read this in Step 5 of [SKILL.md](SKILL.md). Every tracker write goes through `issue-tracker`
(**Safe writes** and `writes.md`). Never create subtasks or call plugin connector actions.

## In-planning mode (called from `build-up-spec`)

Make **zero tracker writes** (no updates, comments, label changes, or moves). Return the outcome to
`build-up-spec`:

- **Approved by PD**: return the exact revision (`r<n>`), approver name and date, source link, and
  `### UX handoff` block so `build-up-spec` shows it in Preview and writes it only after explicit
  product approval (`Approve publication?`).
- **Pending PD approval or draft**: return the resumable draft, open UX questions, and pending
  status so `build-up-spec` publishes with `needs-ui-design` and suggests `/ux-design <id>`
  afterward.

## Standalone mode (`/ux-design <id>`)

Publish **only** after explicit PD approval for the exact revision (`r<n>`) and destinations:

1. **Re-check version and write once to the primary item.**
   - Target is the standalone issue's `## Sources` section, or the shared epic PRD's `## Sources`
     section (**Epic PRD** / **Update an item**).
   - Pass the fetched version guard where supported (`--if-version` / `updatedAt` check per
     `issue-tracker`). Replace an existing `### UX handoff` subsection in place (or append it under
     `## Sources`, creating `## Sources` if absent) while keeping every other section, source
     bullet, comment, label, relation, parent, blocker, and state untouched.
2. **Verify the primary write before any dependent write.**
   - Read the primary item back (**Fetch an item**). Confirm the `### UX handoff` matches `r<n>`
     with no duplicate handoff block, and that all unrelated edits, labels, relations, and state
     survived (`verified`).
   - If the outcome is `unknown`, `pending`, conflict, or lost access, stop and follow
     [recovery.md](recovery.md) — **do not** link any slices until the primary write is `verified`.
3. **Link only affected slices (sliced epics only).**
   - For an epic with child tickets, identify affected (`UI: yes`) slices from the approved
     destinations (skip unaffected `UI: no` slices and closed-unbuilt slices).
   - On each affected slice, update its single `- **UX handoff:** ...` pointer under `## Sources`
     in place via **Update an item** with its version guard, and read back to verify no duplicate
     pointer or clobbered fields.
   - Repeating publication updates the same primary block and slice pointers in place without
     duplicating content or creating subtasks.
4. **Preserve labels and gates.**
   - **Never remove `needs-ui-design` automatically** and never add `ready-for-agent` or move the
     item here. Leave `needs-ui-design` removal to the designer.
   - **Preserve `needs-tech-design`** and all other waiting, type, and unrelated labels.
   - Report the verified primary link, verified slice links (if any), and remind the designer to
     remove `needs-ui-design` once satisfied (naming any other remaining gates such as
     `needs-tech-design` or open blockers that will still hold implementation afterward).
