# An epic

Read this when grilling settles the level as **epic**. [SKILL.md](SKILL.md)'s passing of results
applies.

## Step 5: draft the card and PRD

Run `draft-spec` with `level` set to `epic`, `epic-label` set to the adapter's `Epic label:` (on GitLab,
the value for the `Tracker:` line's tier), `prd` at `<tmp>/prd.md`, and the inputs and ports step 5
passes. It writes the card to `<tmp>/draft.md` and the PRD to `<tmp>/prd.md`. An item refined in place
passes `current` and `current-prd`.

## Step 6: frame the outcome

Run `outcome-framing` with `epic` set to `<tmp>/draft.md` and `output` at `<tmp>/framing.md`. Route on
its result:

- `done`: take the title and description from the output block it wrote.
- `decision needed`: keep the question, its options and its recommendation for step 8's preview. So the
  preview has a framing to show, append the recommended option to the decisions as `<question> ->
  <option> (provisional)`, run `outcome-framing` again, and mark that framing provisional.

Assemble the card as `draft-spec`'s [templates](../draft-spec/templates.md) say: the `Spec:` line (left out
where the PRD shares the body), then the framed description, then the `## WSJF` block. If the user rejects the rewrite at the preview, keep
the draft, placeholders included.

## Step 8: write and hand off

On _publish_, attach the PRD (**Epic PRD**). Where the adapter keeps it as a document, point the card's `Spec:`
line at it.

Move the epic as [moves.md](moves.md) says.

An epic not labelled `needs-tech-design` goes to `slice-spec` in this conversation, without a question,
handing it the epic's id: `slice-spec` reuses the area notes and the decisions in this conversation. An epic handed back as text has no id to slice: the run ends there.
