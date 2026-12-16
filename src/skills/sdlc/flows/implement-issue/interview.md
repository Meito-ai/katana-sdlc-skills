# Settling decisions with a person

Read this before the first question. Every decision put to a person goes through it.

## Rounds

Work the decisions as a tree. Each round asks the whole **frontier** (every decision whose
prerequisites are settled), then waits; a question depending on an open one waits a round. Settle user
journeys first, then failure recovery and re-entry, then other callers, engineering choices last.
Look facts up (files, git, `gh`, cited sources), asking only decisions; a wide search goes to a
sub-agent. Reuse settled answers; reopen one only when scope or evidence changes, saying which. Done
when the frontier is empty and nothing is silently assumed.

## Format

One decision per question, separated by a horizontal rule:

```
❓ **Q3 — How many automatic repair cycles should the agent attempt?**

* **A.** One cycle
* **B.** Three cycles
* **C.** Five cycles

➡️ **B.** Three cycles allow a follow-up fix while keeping retries bounded.

---

❓ **Q4 — Should monitoring wait two minutes after CI turns green?**

➡️ **Yes.** A short wait gives review bots time to report late findings.
```

Offer 2-4 distinct lettered options when several answers are plausible; otherwise ask yes/no,
worded so "yes" accepts the recommendation. A custom answer is welcome.

## Numbering and replies

One `Q` sequence per session, across rounds, handoffs and redrafts. A new decision takes the next
unused number; a clarification keeps its number and title; a changed decision takes a new title and
number ending `(supersedes Q<n>)`, and both answers stay. Record `<question title> -> <answer> (<who answered>)`.

`Q3 B, Q4 Yes` answers those; `Yes to all` accepts the round's recommendations except approvals.
Unaddressed questions stay open. Ask back on an unknown number, an unoffered option or a reply that
fits two questions.

## Approvals

An approval is its own yes/no question: `Approve the plan?`, `Approve design revision r<n>?` or
`Approve publication?`. Only an explicit yes to that number approves. Number each draft shown
(`r1`, `r2`, ...); a material edit makes the next revision, lists what changed and needs a new
approval; unrelated answers stay settled. Record design approval before publication.
