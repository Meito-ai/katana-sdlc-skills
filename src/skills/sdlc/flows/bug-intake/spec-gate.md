# The spec gate

Read this when step 5's check opens the gate, when a reproduction `failed` (step 4), when step 7
finds no `Backlog:` line, or when a handed-over run is still the wrong kind ([handoff.md](handoff.md)).
It is the one place this flow stops for a person. [SKILL.md](SKILL.md)'s
bindings and routing apply.

Run `grilling` in rounds, on the draft. After `insufficient detail` with no `Backlog:` line, the gate asks
the target and nothing else, then goes to the preview.

A handed-over run that is still the wrong kind has a round one of that one question alone: no
restatement, no redraft and no preview.

## Round one

Open with the restatement: every line of `<run>/restate-input.md` (steps, expected, actual and
environment) with its source, or its placeholder, for the user to strike. Append each strike to the
decisions file; a struck line becomes a placeholder when the draft reruns.

Then ask one question for each reason, numbered, each with a recommended answer:

| Reason | Question |
|---|---|
| `provisional: <question>` | that question, with its options and the recommendation taken |
| `expected behaviour unsourced` | the behaviour the fix is held to; recommend the drafted one |
| `placeholder in criteria` | the value of each placeholder, listed in the one question |
| `unconfirmed current behaviour` | after a failed reproduction: _ask the reporter_ or _stop_; recommend asking, and name any already-works match as the likely cause |
| no `Backlog:` line | the target, listing the targets (**List targets**) |

Append each answer to the decisions file. A line for a question replaces its `(provisional)` line.

## Redraft

After _stop_, end the run; for a tracker item, offer to post what was tried (**Comment**), on the
user's yes only. Otherwise run `draft-issue` again as step 5 says, and `wsjf` again when step 5 scored the draft, so the draft
carries the answers. After _ask the reporter_, the draft is step 6's unconfirmed form.

## Preview

The last round. Open with what needs the user's judgement:

- the corrections grounding made, from `<run>/report.md`;
- the open choices of `<run>/design/design.md`, each with its options and recommendation;
- the WSJF score from `<run>/wsjf.json`, in the form `wsjf`'s "Showing a result" section
  (`callers.md`) gives, with the problems it listed;
- the labels the plan lists as `missing`, each offered for creation: publishing creates only the ones
  the user says yes to (**Labels**).

Then show exactly what will be written: the title, the body, the labels, the related and duplicate
links with every text fallback the adapter applies to them, the triage notes, the target (which the
user may change), and, for an item updated in place, what changes. Where the adapter declares a body
limit, warn when the body exceeds it. A Critical bug leads with "fix now".

Ask once: _publish / edit_. An edit is appended to the decisions file and goes back to `draft-issue`;
an edit to a WSJF input goes back to `wsjf` through its `overrides` input.
