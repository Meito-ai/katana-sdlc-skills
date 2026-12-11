# Restating the input

Read this at the restate step. The flow lays out what the user gave as a **restatement**: the same
content, laid out so the next step can check it line by line. Every statement is **sourced**, from the
input, a source or the area notes, with its source named, or is a **placeholder** (`[add baseline]`,
`[add version]`, …) for a gap. The restatement adds no fact of its own. It stays in the conversation, for
the person to strike a wrong line and for the steps after it to read.

## The kind

The flow restates its own kind: `build-up-spec` an **idea**, `bug-intake` a **bug**. A bug is something
that worked, or should work, and doesn't; a feature request or an improvement is not a bug. Judge the
input and every source by that before laying anything out.

Input of the other kind goes to the other flow:

- **Nobody handed it on** (the user ran this flow directly): stop, and point the user to the other flow:
  `/bug-intake <report>` for a bug, `/build-up-spec <idea>` for an idea.
- **`intake` or the other flow handed it on**: read the last decisions line for the question
  `Does this report something broken or ask for something new?`.
  - No line, or a `(provisional)` one: triage's own judgment, which nobody settled. Append
    `Does this report something broken or ask for something new? -> <bug or feature> (corrected by the restatement)`
    and run the other flow in this conversation on the same request, handing it the decisions, the area
    notes and the sources. When it is not installed, end `blocked: <flow> not installed`.
  - Any other line: a person settled it, or a restatement already corrected it. End
    `blocked: kind disagrees`, naming the question, its answer and the kind the restatement found.

## An idea

- **Problem**: who has it, what happens today, and why it matters.
- **Type**: product, tech or compliance, with a one-line rationale, by step 1 (Type) of
  `outcome-framing`'s decision tree. When the input does not answer a node, write the type as
  `open: <the node's question>`.
- **Facts**: each fact derived, with its source.
- **Gaps**: each gap, as a placeholder.

## A bug

**Steps**, **Expected**, **Actual** and **Environment** (version, platform, data, account), each
statement sourced or a placeholder.
