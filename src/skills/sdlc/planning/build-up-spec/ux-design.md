# When and how to handle UX design

Read this in step 4 once product requirements and the recovery walk are settled. Resolve UX timing
independently of technical design — a routine technical assessment never suppresses the UX choice,
and technical design can be settled or deferred on any UX path.

## Without `ux-design` installed

Retain the manual workflow: settle whether a UI design is needed (`settled (<link>)`, `needed`, or
`none`). `needed` records `needs-ui-design` in step 5, blocking implementation (not slicing) until
a Product Designer attaches the design under `## Sources` and removes the label.

## With `ux-design` installed

Honour an explicit UX choice in the request. Otherwise ask once, independently of technical design,
how to handle UX:

1. **No UX needed.** Skip UX discovery and continue planning without a UX gate.
2. **Already approved.** Capture the design link and exact revision. Skip discovery and reuse it
   unless requirements or design materially change. An unapproved mockup goes through critique
   (path 3 or 4).
3. **Design now.** Run `ux-design` in this session with the settled requirements, area notes, and
   any supplied design link (continuing the session's `Q` sequence). A PO, Engineer, or PD can
   draft the flow, review findings, and revise it. `ux-design` makes **zero tracker writes** here
   and returns its result to `build-up-spec`:
   - **PD-approved revision**: confirm the target destination(s) (issue or epic spec) before a PD —
     or a PO or Engineer explicitly acting as PD — explicitly approves the exact revision and
     destinations (`Approve UX design revision r<n> for <destinations>?`). Carry the approved
     handoff into `draft-spec` and step 8 preview, and publish it only after `Approve publication?`.
     Spec approval alone never approves UX, and only a designer clears an existing `needs-ui-design`
     label.
   - **Still awaiting PD approval**: preserve the draft reference, open UX questions, and critique
     status, and follow path 4 below.
4. **Defer to a PD.** Continue planning without waiting for UX. In step 5 and step 8 publication,
   record the open design questions, any draft reference, and `needs-ui-design` (withholding
   `ready-for-agent`).

## After publication

When UX is deferred or awaiting PD approval, name the published ticket ID and suggest
`/ux-design <id>` so a PD can resume from the ticket in a fresh session (reusing settled
requirements and any draft). Do not launch `/ux-design` automatically. When technical design is
also deferred, name both `/ux-design <id>` and `/tech-design <id>`; resolving either preserves the
other gate.
