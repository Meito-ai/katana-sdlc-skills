# Restating the input

Lay out the input as a structured **restatement** in conversation for line-by-line review. Every statement
cites a source (input, source doc, or area notes) or uses a placeholder (`[add baseline]`, `[add version]`,
…); invent no facts.

## Kind check

`build-up-spec` handles **ideas** (features/improvements); `bug-intake` handles **bugs** (worked or should
work, and doesn't). Judge input + sources first; if it belongs to the peer flow:

- **Direct user run**: stop and point to `/bug-intake <report>` or `/build-up-spec <idea>`.
- **Handed on by `intake` or peer flow**: check the last `decisions` line for
  `Does this report something broken or ask for something new?`:
  - Absent or `(provisional)`: append
    `Does this report something broken or ask for something new? -> <bug or feature> (corrected by the restatement)`
    and run the peer flow in this conversation with `decisions`, `area-notes`, and `sources` (if not
    installed -> `blocked: <flow> not installed`).
  - Settled by a person or already corrected: end `blocked: kind disagrees`, naming question, answer, and
    found kind.

## Idea layout

- **Problem**: who has it, status quo, why it matters.
- **Type**: `product`, `tech`, or `compliance` + rationale via `outcome-framing` Step 1 (or
  `open: <node question>`).
- **Facts**: each with source. **Gaps**: each as placeholder.

## Bug layout

**Steps**, **Expected**, **Actual**, and **Environment** (version, platform, data, account), each sourced or
a placeholder.
