# The preview

Step 8's single check before publishing:

## Prepare

1. **Ground**: verify every statement in the draft against its source; surface any grounding
   correction conflicting with a settled decision as a preview question.
2. **Target**: read `Backlog:` ([Tracker lines](../issue-tracker/SKILL.md#tracker-lines)) and
   propose it (or use round-1 answer and record `Backlog:`; update if the user changes default).
3. **Labels**: review the planned labels (`add`, `remove`, `missing`). Offer each missing label for
   creation (**Labels**); publishing creates approved ones and omits declined ones. Leave native
   priority unchanged.

## Show

1. **Needs judgement**: grounding corrections; any new gap since design approval; any provisional
   assumption; `outcome-framing` changes; open placeholders; missing labels offered for creation.
2. **UX & technical design**:
   - **UX**: show `none`, `already approved` (link and revision), `PD-approved handoff` (exact
     revision `r<n>`, PD approver, and handoff under `## Sources`), or `deferred / awaiting PD
     approval` (open UX questions, any draft reference, and `needs-ui-design`). Never publish an
     unapproved UX revision as approved; pending UX publishes only with `needs-ui-design`.
   - **Technical — routine**: show each interface and testing seam marked agent-chosen with its
     prior art; no Engineer approval is needed.
   - **Technical — deferred**: show the significant open decisions and `needs-tech-design` handoff.
   - **Technical — settled now**: show the approved interfaces/implementation decisions, testing
     seams, and significant decisions (with alternatives considered, rationale, and ADR ownership
     for implementation). Never publish with an unapproved significant technical design revision;
     return to step 4 to settle it first.
3. **Exact write**: title, card + PRD or issue body, labels, parent/related/duplicate links (with
   adapter text fallbacks), target, PRD amendments, diff of changes vs preserved fields when
   refining, any separate item explicitly approved in grilling, and any adapter body-limit warning.
4. **WSJF** (when `wsjf` ran): ranked score and rationale (`wsjf` `callers.md` format) plus any
   problems and each anchor issue that would get a score.

Ask `Approve publication?` as its own yes/no question in [interview.md](interview.md) format, with
the current draft shown; an edit is the custom answer ([edits.md](edits.md)). It approves this
preview only — never a pending UX or technical design revision.
