# The preview

Step 8's single check before publishing:

## Prepare

1. **Ground**: read `draft-spec`'s report; surface any grounding correction conflicting with a settled
   decision as a preview question.
2. **Target**: read `Backlog:` ([Tracker lines](../issue-tracker/SKILL.md#tracker-lines)) and propose it
   (or use round-1 answer and record `Backlog:`; update if user changes default).
3. **Labels**: read `draft-spec`'s plan (`add`, `remove`, `missing`). Offer each `missing` label for
   creation (**Labels**); publishing creates un-struck ones and omits struck ones. Leave native priority
   unchanged.

## Show

1. **Needs judgement**: grounding corrections; any new gap since design approval;
   formal-model result/bounds/counterexample; any provisional `decision needed` (options +
   recommendations); `outcome-framing` `Changed` list; open placeholders; labels offered for creation.
2. **Design**: if routine, show `## Artifact lifecycle` with the agent's answers alongside each
   interface and seam marked agent-chosen with the prior art it follows, and any open choice with its
   recommendation; no Engineer approval is needed. For deferred design, show the significant decisions
   and handoff. For immediate design, include resolved choices, `## Coupling` and `## Artifact lifecycle`
   alongside `## Key interfaces` (epic: `## Implementation decisions`), and approved proposals under
   `## Proposed ADRs` in the issue or PRD, with rationale, alternatives considered (including rejected
   alternatives from `## Alternatives`), applicable criteria and Engineer approval (omitting
   `## Alternatives`). Any remaining `open:` lifecycle row or unresolved choice returns to step 4's
   design round per [deferred.md](deferred.md) instead of publishing.
3. **Exact write**: title, card + PRD or issue body, labels, parent/related/duplicate links (with adapter
   text fallbacks), target, PRD amendments, diff of changes vs preserved fields when refining, any
   separate item explicitly approved in grilling (listed as its own line with title, target and labels),
   and any adapter body-limit warning.
4. **WSJF**: from `<tmp>/wsjf.json` in `wsjf` `callers.md` format + problems.

Ask `Approve publication?` as its own question in [interview.md](interview.md) format, with the
current draft shown; an edit is the custom answer ([edits.md](edits.md)). It approves this preview
only, never a pending design revision.
