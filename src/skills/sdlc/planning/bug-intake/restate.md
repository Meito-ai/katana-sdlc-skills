# Restating the input

Lay out the input as a structured **restatement** in conversation for line-by-line review. Every statement
cites a source (input, source doc, or area notes) or uses a placeholder (`[add baseline]`, `[add version]`,
…); invent no facts.

## Kind check

`build-up-spec` handles **ideas** (features/improvements); `bug-intake` handles **bugs** (worked or should
work, and doesn't). Judge input + sources first; if it belongs to the peer flow:

- **Direct user run**: stop and point to `/bug-intake <report>` or `/build-up-spec <idea>`.
- **Handed on by `intake` or peer flow**, or run by the user after it in this conversation: check whether a person has already confirmed whether the report is a bug or a new feature:
  - Unsettled or provisional: record the correction and continue in the peer skill (`bug-intake` or `build-up-spec`) in this conversation with [everything gathered](#findings-handed-over) (if not installed, stop and say so).
  - Already confirmed by a person or already corrected once: stop and explain the mismatch between the confirmed kind and the evidence.

## Findings handed over

`intake` or the peer flow hands over sources, area notes, workspace bindings and the duplicate search (target,
terms, matches, and whether it finished), with the commit and item versions they were read at. Findings from earlier in
this conversation count too. Reuse them and refresh only the part that no longer holds, now and whenever a
later answer changes the request or target:

- **Request** has a new outcome, scope or expected behaviour: the search, and the area notes for that part.
- **Target** changed to one the search did not cover: the search, plus the workspace when other repos are
  affected.
- **Source, code or tracker item** changed since the version it was read at: that reading and
  what was built on it.
- **Search** did not finish, comes from an earlier session, or leaves out something this flow needs, such as
  parent epics: only the missing or old part.

## Idea layout

- **Problem**: who has it, status quo, why it matters.
- **Type**: `product`, `tech`, or `compliance` + rationale via `outcome-framing` Step 1 (or
  `open: <node question>`).
- **Facts**: each with source. **Gaps**: each as placeholder.

## Bug layout

**Steps**, **Expected**, **Actual**, and **Environment** (version, platform, data, account), each sourced or
a placeholder.
