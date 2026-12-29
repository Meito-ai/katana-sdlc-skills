---
name: intake
description: "Classify a request, error report, or tracker item. Answer questions, record duplicates, continue into planning, or report when implementation can start."
disable-model-invocation: true
metadata:
  adapted-from: "https://github.com/warpdotdev/warp-factory-examples/tree/dd169643/examples/warp-default-blueprint; https://github.com/mattpocock/skills/tree/f3fc5632/skills/engineering/triage"
  adapted-license: "MIT, Denver Technologies, Inc. (Warp), see LICENSE-warp-factory-examples; MIT, Matt Pocock, see LICENSE-mattpocock-skills"
---

# Intake

Classify any incoming request — free text, an error/bug report, or a tracker item — and route it to
the right next step so nobody has to choose one up front.

Ask nothing during triage itself: when goal or kind is ambiguous, choose the best-supported default
(marking it provisional so the downstream skill confirms it with a person). Never close an item as
`wontfix` here — only a person decides that in `build-up-spec` or `bug-intake`.

## Requirements

- **`survey-area`**, **`check-ready`**, and **`issue-tracker`** (operations named in bold below).
- **In a factory repo** (`<!-- factory-repo:start -->` in `AGENTS.md`): **`resolve-workspace`**.
- **Downstream skills by route**: `bug-intake`, `build-up-spec`, and `slice-spec`.
- **When installed:** `implement-issue`.

## 1. Answer a local question

When the input is a clear, read-only question the repository can answer ("Where is the CSV parser?", "What
does the export do with an empty order?"), follow [answer.md](answer.md) now and stop, with no tracker call,
configuration question, duplicate search, readiness check or write. In a factory repo, `resolve-workspace`
finds the checkout that holds the code.

Continue with step 2 instead when the input:

- is a tracker item, or asks something only the tracker knows (status, owner, priority, whether an item
  exists);
- reports broken behaviour, even as a question ("Why does the export drop orders?");
- asks for a change, a diagnosis or an estimate, or could mean one of these.

## 2. Gather context

Resolve the tracker adapter per [issue-tracker](../issue-tracker/SKILL.md). Read the request and its
origin:

- **Tracker item** (id or URL): **Fetch an item** (title, body, state, labels, children, blockers,
  comments, and **Epic PRD** if applicable). Stop if the item is already closed.
- **Error/bug report**: stack trace, alert, or automated failure report.
- **Free text, URL, or file**: fetch a URL's page or read the local file as a cited source.

Locate the knowledge base (`Knowledge base:` in the katana block, else where `AGENTS.md`/`CLAUDE.md`
points, else `docs/`). In a factory repo, run `resolve-workspace` to map affected repos and
checkouts (taking its recommended role provisionally if a target is open).

Run `survey-area` to inspect relevant code, tests, glossary terms, and prior decisions. **Search**
the tracker (in `Backlog:` or across targets) for open or closed items tracking the same work or
overlapping it, and, unless the input reports broken behaviour, open epics it could belong to. Leave out the
item itself. If the tracker is unreachable, note that search could not run and continue.

Run `check-ready` on the item (with PRD, blockers, and area notes) to see whether it is already
buildable, blocked, or needs specification/slicing.

## 3. Choose one route

Apply the first rule that matches, citing evidence from the request, code, candidates, and readiness:

1. **Closed tracker item**: stop and report it is closed.
2. **Question, diagnosis, opinion, or estimate** (not reporting broken behaviour): route to
   **answer** ([answer.md](answer.md)).
3. **Candidate tracks the same work** (same domain concept, unless explicitly excluded): route to
   **duplicate** (candidate item).
4. **Epic with children** (unless `check-ready` judges it as built whole with requirements left): if open
   children exist, route to **ready** (`implement-issue` can deliver the spec graph or an unblocked child);
   if none are open, stop and report no open children.
5. **New capability already implemented** in code/tests: route to **duplicate** (code location).
6. **Needs slicing** (`check-ready` reports `slice first`, and its spec and technical design are settled):
   route to **slice**. An open blocker or `needs-ui-design` holds building, not slicing.
7. **Open blocker or `needs-ui-design`**: stop and report the blocker or missing UX design (suggest
   `/ux-design <id>` when installed and `needs-ui-design` is open).
8. **Ready** (`check-ready` reports a ready issue, epic to build whole, or trivial change): route to
   **ready**.
9. **Broken behaviour** (something worked or should work and fails): route to **bug**.
10. **New feature or change**: route to **feature**.

## 4. Hand off

Carry the request, sources, area notes, workspace bindings, any provisional assumptions, and the duplicate
search (target, terms, every match, and whether it finished) into the handoff, with the commit and any item
version they were read at. Where only the user can start the next skill, state these findings and give its
command, to run in this conversation:

- **`answer`**: follow [answer.md](answer.md). If investigation reveals a real change is needed, add
  the findings to the request and re-route once as a change (never loop twice). Otherwise return the
  cited answer and leave any tracker item untouched.
- **`duplicate`**: report both links. The original was only discovered, so ask once before a **Comment**
  with the request on it and, if the input is a tracker item, **Close as duplicate**; on no, write
  nothing. Unattended, leave the note in `bug-intake`'s [matches.md](../bug-intake/matches.md) on the input
  item instead. For a code-only match, report the code location and stop.
- **`bug`**: hand off to `bug-intake`.
- **`feature`**: hand off to `build-up-spec`.
- **`slice`**: hand off to `slice-spec`.
- **`ready`**: report the readiness verdict and any blockers, then recommend `implement-issue`
  with the handoff context. Stop here unless the user explicitly asks to proceed with implementation
  in the original request or a follow-up. When they do, run `implement-issue` with the gathered
  context. If it is not installed, move and change nothing: say that `/setup-katana-skills` adds it with
  **Build an issue**. Treat ready verdicts and `ready-for-agent` labels as readiness signals only.
  Worktree creation, workspace registration, dependency installation, and implementation checks
  belong to authorized pickup.
