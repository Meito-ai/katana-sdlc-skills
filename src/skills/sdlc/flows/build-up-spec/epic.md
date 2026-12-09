# An epic

Read this when grilling settles the level as **epic**. [SKILL.md](SKILL.md)'s bindings and routing
apply.

## Step 5: draft the card and PRD

Run `draft-prd` with `epic-label` set to the adapter's `Epic label:` (on GitLab, the value for the
`Tracker:` line's tier), and the inputs and ports step 5 passes to either drafting skill. It writes the
card to `<run>/draft-prd.md` and the PRD to `<run>/prd.md`. An item refined in place passes
`current-card` and `current-prd`.

## Step 6: frame the outcome

Run `outcome-framing` with `epic` set to `<run>/draft-prd.md`. Route on its result:

- `done`: take the title and description from the output block it wrote.
- `decision needed`: keep the question, its options and its recommendation for step 8's preview. So the
  preview has a framing to show, append the recommended option to the decisions file as `<question> ->
  <option> (provisional)`, run `outcome-framing` again, and mark that framing provisional.

Assemble the card as `draft-prd`'s [templates](../draft-prd/templates.md) say: the `Spec:` line (left out
where the PRD shares the body), then the framed description, then the `## WSJF` block. If the user rejects the rewrite at the preview, keep
the draft, placeholders included.

## Step 8: write and hand off

On _publish_, attach the PRD (**Epic PRD**). Where the adapter keeps it as a document, point the card's `Spec:`
line at it.

Move the epic by its design states alone, as [moves.md](moves.md) says: it reaches `ready` only when
`slice-spec` publishes its tickets.

An epic not labelled `needs-tech-design` goes to `slice-spec` in this conversation, without a question,
handing it the epic's id and the run folder: `slice-spec` reuses its area notes and decisions file, and
removes the folder when it ends. An epic handed back as text has no id to slice: the run ends there.
