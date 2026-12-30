# Restating the input

Lay out the input as a structured **restatement** in conversation for line-by-line review. Every statement
cites a source (input, source doc, or area notes) or uses a placeholder (`[add baseline]`, `[add version]`,
…); invent no facts.

## Kind check

`build-up-spec` handles **ideas** (features/improvements); `bug-intake` handles **bugs** (worked or should
work, and doesn't). Judge input + sources first; if it belongs to the peer flow:

- **Direct user run**: stop and point to `/bug-intake <report>` or `/build-up-spec <idea>`.
- **Handed on by `intake` or peer flow**, or run by the user after it in this conversation: check whether a person has already confirmed whether the report is a bug or a new feature:
  - Unsettled or provisional: record the correction and continue in the peer skill (`bug-intake` or `build-up-spec`) in this conversation with the gathered notes, sources and duplicate search (if not installed, stop and say so).
  - Already confirmed by a person or already corrected once: stop and explain the mismatch between the confirmed kind and the evidence.

## Idea layout

- **Problem**: who has it, status quo, why it matters.
- **Type**: `product`, `tech`, or `compliance` + rationale via `outcome-framing` Step 1 (or
  `open: <node question>`).
- **Facts**: each with source. **Gaps**: each as placeholder.

## Bug layout

**Steps**, **Expected**, **Actual**, and **Environment** (version, platform, data, account), each sourced or
a placeholder.
