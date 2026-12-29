---
name: ux-design
description: "Draft, critique, and publish designer-approved UX handoffs before implementation. Use during planning, standalone on a ticket, or for review-only UX critique."
metadata:
  requires: "https://github.com/pbakaus/impeccable/blob/skill-v4.13.22/.agents/skills/impeccable/reference/shape.md; https://github.com/anthropics/knowledge-work-plugins/blob/cda82fc853026cda5cfac488ea6d931cf5c89859/design/skills/design-critique/SKILL.md; https://github.com/anthropics/knowledge-work-plugins/blob/cda82fc853026cda5cfac488ea6d931cf5c89859/design/skills/design-handoff/SKILL.md"
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-license: "MIT, Matt Pocock, see LICENSE-mattpocock-skills"
---

# UX Design

Shape a proposed UX flow, critique each revision in a separate pass, obtain explicit Product Designer
(PD) approval for the exact revision and destinations, and hand off an engineering-ready UX note
before implementation. Do not write production code, open PRs, or remove `needs-ui-design` here.

Modes:

- **`/ux-design <issue or topic> [design link]`** — shape (when no design is supplied), critique,
  revise, obtain explicit PD approval, and return or publish the handoff.
- **`/ux-design review <issue or design>`** — review-only mode: run the separate critique pass,
  return structured findings, and stop with **zero tracker writes** and no publication.

## Requirements

- Upstream (declared in `apm.yml`; requires `apm >= 0.39.4`):
  - **`impeccable`** (`pbakaus/impeccable` `skill-v4.13.22`, pinned by target to its agent-skills
    and Claude builds): read its `reference/shape.md` planning instructions directly. **Do not**
    run `scripts/impeccable` or trigger implicit engine downloads.
  - **`design-critique`** and **`design-handoff`** (`anthropics/knowledge-work-plugins` at
    `cda82fc853026cda5cfac488ea6d931cf5c89859`, installed as individual skill folders): use their
    critique and handoff structures directly. **Do not** invoke plugin connector actions
    (`~~design tool`, `~~project tracker`) or create subtasks. Katana owns all approvals and tracker
    writes.
- **`issue-tracker`** when reading or updating a tracked item.
- **In a factory repo** (`<!-- factory-repo:start -->` in `AGENTS.md`): **`resolve-workspace`**.

## 1. Gather context, components, and resumption state

If a tracker item is named, resolve `issue-tracker` (respecting any repo `label-map` and `States:`
/ `States: none`) and **Fetch an item** (title, body, state, labels, comments, parent, children,
blockers, epic PRD, and `updatedAt`/version). Stop on a closed or `wontfix` item; if requirements
are missing, `needs-spec`, or unconfirmed without a named-person go-ahead, point back to
`/build-up-spec`. In a factory repo, run `resolve-workspace` to inspect affected repos, UI
components, tokens, and design docs.

Inspect existing UI components, design tokens, copy conventions, and layout patterns in the
codebase so proposals reuse existing primitives instead of inventing new ones.

Check for earlier UX work on the item (or passed in from `build-up-spec`):

- **Already approved**: if an approved UX link and revision exist and neither the requirements nor
  the design revision materially changed, verify and reuse it without redoing discovery. If either
  materially changed, earlier approval is void — continue from Step 3 (or Step 2 if a new flow is
  needed) for fresh critique and approval.
- **Resuming a draft or deferred ticket**: reuse the settled requirements and retrieve any saved
  draft, open UX questions, or prior findings on the item. Recheck the source revision and item
  version for changes since the draft, and resume at the **first unresolved decision** rather than
  re-asking settled questions.
- **Missing or inaccessible input**: if a linked design, mockup, or screenshot cannot be read or
  lacks evidence needed for critique, follow [recovery.md](recovery.md) instead of guessing.

## 2. Propose or ingest the UX revision

- **Supplied design, mockup, or link**: skip discovery and start at Step 3 critique. Record its
  source reference and exact revision identifier (version, commit/file hash, URL revision, or `r<n>`).
- **New flow requested**: follow `impeccable`'s `reference/shape.md` discovery and brief guidance
  (without writing code or running `scripts/impeccable`), asking only open UX decisions in rounds
  per [interview.md](interview.md) (continuing the session's `Q` sequence when invoked from
  `build-up-spec`). Reuse settled requirements and existing components to propose a numbered
  revision (`r1`, `r2`, ...) with a **numbered user flow** covering entry points, happy path,
  permissions, empty/loading/error/partial states, and recovery. Include a concise wireframe
  (structured layout or ASCII sketch) or linked design whenever layout matters.

## 3. Critique in a separate pass

Run a **separate critique pass** per [critique.md](critique.md) using `design-critique` against the
settled criteria and existing components (delegate to an independent review subagent when
available, or perform a distinct, adversarial review pass that does not assume the draft is right).

- Every finding must record **evidence**, **impact**, **severity** (`blocker`, `major`, `minor`),
  **fix**, and **verification**. Unobservable behavior stays explicitly **unverified**.
- **Review-only mode** (`/ux-design review ...`): present the findings and stop with zero tracker
  writes.
- **Blocker gate**: if any finding blocks safe completion (e.g. unsafe retries or duplicate side
  effects, broken permissions, missing recovery, or a violated requirement), withhold approval until
  the affected paths are revised into the next numbered revision (`r<n+1>`) and re-critiqued.
- **Scope change**: if fixing a finding changes product scope or requirements, withhold UX approval
  and return the proposed scope change to spec review (`/build-up-spec` or the calling planning
  session).

## 4. Draft handoff and obtain explicit PD approval

Once all blockers are resolved (and no unresolved scope change remains), draft the engineering
handoff per [handoff.md](handoff.md) using `design-handoff`.

Approval rules:

- **Explicit PD approval required**: obtain explicit approval from the person acting as **Product
  Designer** (a PO or Engineer explicitly acting as PD may approve in the same session) for the
  **exact revision (`r<n>`)** and its **exact destinations** (standalone issue, or shared epic spec
  plus which affected slices will link to it). Ask `Approve UX design revision r<n> for <destinations>?`
  as its own yes/no question per [interview.md](interview.md).
- **Never treat spec approval as UX approval.** Any material change after approval creates
  `r<n+1>`, invalidates the earlier approval, and requires fresh Step 3 critique and fresh explicit
  PD approval.
- **Unapproved, delegated, or unattended runs**: when running unattended/headless, or when the
  active user is drafting for another PD who has not approved yet, do not approve or publish —
  return the resumable draft (revision, flow/wireframe, critique status, open questions, and draft
  handoff) only.

## 5. Return or publish

Follow [publication.md](publication.md) (and [recovery.md](recovery.md) on any uncertain write,
conflict, or lost access):

- **Called from `build-up-spec`**: make **zero tracker writes**. Return either the PD-approved
  handoff (with approver and revision) for the spec preview, or the resumable draft and open
  questions for the deferred `needs-ui-design` path.
- **Standalone after explicit PD approval**: store the approved handoff **once**, updated in place
  under `## Sources` on the standalone issue or shared epic PRD, verify the write before linking
  only affected (`UI: yes`) slices to that verified revision, preserve all unrelated edits, labels,
  relations, and state, and **leave `needs-ui-design` removal to the designer** (preserving
  `needs-tech-design` and any other gates).
