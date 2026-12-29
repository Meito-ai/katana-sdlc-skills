# Restating the input

Lay out the input as a structured **restatement** in conversation for line-by-line review. Every statement
cites a source (input, source doc, or area notes) or uses a placeholder (`[add baseline]`, `[add version]`,
…); invent no facts.

## Kind check

`build-up-spec` handles **ideas** (features/improvements); `bug-intake` handles **bugs** (worked or should
work, and doesn't). Judge input + sources first; if it belongs to the peer flow:

- **Direct user run**: stop and point to `/bug-intake <report>` or `/build-up-spec <idea>`.
- **Handed on by `intake` or peer flow**: check whether a person has already confirmed whether the report is a bug or a new feature:
  - Unsettled or provisional: record the correction and continue in the peer skill (`bug-intake` or `build-up-spec`) in this conversation with [everything gathered](#findings-handed-over) (if not installed, stop and say so).
  - Already confirmed by a person or already corrected once: stop and explain the mismatch between the confirmed kind and the evidence.

## Findings handed over

`intake` or the peer flow hands over sources, area notes, workspace bindings and the duplicate search (target,
terms, matches, and whether it finished). Findings from earlier in this conversation count too, as when the
user starts this skill by its command after `intake`. Rely on them instead of gathering them again. Refresh
only the part that no longer holds, now and whenever a later answer changes the request or target:

- **Request** has a new outcome, scope or expected behaviour: the search, and the area notes for that part.
- **Target** changed: the search, plus the workspace when other repos are affected.
- **Source, code or tracker item** changed since it was read: that reading and what was built on it.
- **Search** did not finish, comes from an earlier session, or leaves out something this flow needs, such as
  parent epics: only the missing or old part.

The check right before publication is always a fresh **Search**.

## Idea layout

- **Problem**: who has it, status quo, why it matters.
- **Type**: `product`, `tech`, or `compliance` + rationale via `outcome-framing` Step 1 (or
  `open: <node question>`).
- **Facts**: each with source. **Gaps**: each as placeholder.

## Bug layout

**Steps**, **Expected**, **Actual**, and **Environment** (version, platform, data, account), each sourced or
a placeholder.
