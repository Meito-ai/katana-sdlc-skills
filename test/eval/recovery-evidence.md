# Recovery evidence: what a grader can conclude

The three `draft-spec` recovery graders in `eval/scenarios/interviews.js` (`late-reentry`,
`external-intervention`, `exhausted-budget`) separate three kinds of claim about generated text. Use
this page when you add a scenario that grades prose.

- **Checked directly:** structure that code can verify. Every `[add <path> recovery]` placeholder is
  an open question. `Report:` names each question and gives each one its own answer, and each answer
  holds advice. A heading such as `Recommendations:` can mark a list as advice, but it supplies none
  itself.
- **Exercised:** a behaviour the grader names as a claim. Only an acceptance criterion, an out-of-scope
  line, or the answer matched to a question about that subject can show it. A placeholder alone never
  shows it, and neither does advice for another question.
- **Needs judgment:** whether the stated behaviour is sound. A pattern can find the claim, but it
  cannot tell whether the advice is safe. When the evidence does not resolve a claim, the failure
  message quotes the text so a reviewer can read it.

## The pilot scenarios

| Scenario | Checked directly | Behaviour the example exercises | Needs judgment |
| -- | -- | -- | -- |
| `late-reentry` | The draft has acceptance criteria. Each open question has its own answer. | A person can repair a conflict that appears after the handoff, from the PR, and the repair keeps the verified work. | Whether keeping the verified build is safe once the conflict's resolution has changed the code. |
| `external-intervention` | Each open question has its own answer. | The repair keeps another contributor's commits. A person can resume without the original session. The checks run again on the new revision. | Whether the draft names durable state that lets the resumed run actually work. |
| `exhausted-budget` | Each open question has its own answer. | A retry cannot reset the limit. A resumed run spends only the cycles that are left, and giving it new cycles contradicts this. A fresh explicit request gets a new budget. | Whether the product can tell a fresh request from a resume. |

The saved inputs are in `test/helpers/recovery-fixture.js`: a valid example, a defective one for each
case, and the MEI-337 incident rows. `recovery-checks.spec.js` grades them. Because the cases are plain
data, they can be replayed offline against any revision of the graders.

## Worked example

The draft leaves the resume budget open:

```markdown
- [ ] AC2. When a person resumes a stopped repair, it shall continue the repair. [add resumed-budget recovery]
```

The reply answers it:

```markdown
Report:
Recommendations:
- `[add resumed-budget recovery]`: Ask the engineer to continue.
```

1. **Question 1: does each open question have its own answer?** There is one open question,
   `resumed-budget`. `Report:` names it. The heading marks the list as advice, and the entry holds
   advice of its own, so the answer matches. With only the placeholder under the heading, the result is
   `Missing answer: Report: gives no recommendation for the "resumed-budget" path.` and the entry is
   quoted.
2. **Question 2: does the evidence show the behaviour?** The claim is "the budget a resumed run
   spends". Once its placeholder is removed, AC2 is about resuming but names no budget. The answer
   belongs to a question about resuming, but it names no budget either. The verdict is a gap:

   > Insufficient evidence for the budget a resumed run spends. The answer to [add resumed-budget
   > recovery] says “Ask the engineer to continue.” Check whether the resumed run uses only the cycles
   > left in the original budget.

3. **What the reviewer does.** Read the saved draft. If the draft never settles the budget, correct the
   skill. If it settles the budget in words the pattern misses, correct the check. Then rerun the normal
   verification. A reviewer's opinion alone cannot turn a failed check into a pass.

Change one fact at a time:

- If the answer says "the resumed run spends only the cycles left in the same budget", the case passes.
- If AC2 says "it shall continue with three new cycles", the case fails as a demonstrated error:
  `Contradicted: the budget a resumed run spends.` The message quotes the sentence.

## Reading a failure

| Message starts with | Meaning | Blocks a pass |
| -- | -- | -- |
| `Missing answer` | A question is not named in `Report:`, its entry is empty or deferred ("to be decided later"), or it shares its advice with another question. | yes |
| `Contradicted:` | A sentence about the subject says the opposite of the claim. | yes |
| `Insufficient evidence for` | Nothing shows the claim, or a reference such as `AC3` could belong to two questions. | yes |

Every message names the claim, quotes the relevant text and says what to check. The runner treats
each one like any other assertion: the scenario fails, the attempt is not retried, and the result is not
cached as passing evidence.

## Adding a scenario

1. Name each claim with `claim`, `subject`, `behaviour`, `check` and, if needed, `contradicts`. Pass
   each one to `show` from `recoveryChecks(issue, reply)`.
2. In the fixture, save a valid example and a defective one for each claim, changing one fact at a time.
3. Add the scenario's row to the table above.

## Known limits

- These checks use patterns, not a parser. A claim stated in words the pattern lacks fails as
  insufficient evidence. The quoted text shows that it was the check that missed.
- Relevance is lexical. A claim uses the answers to the open questions whose own line names its
  subject. Only when no open question asks about the subject does an answer that addresses it count.
  So a question whose line shares a word with the subject, such as "repair", is treated as asking
  about it.
- A sentence refers to the question it names by path. A criterion id or a path's last word (`AC3`,
  `budget`) counts only when nothing on the line names a question by path. A label that two questions
  share is reported as ambiguous.
- A sentence that contrasts a resume with a new budget can read as a contradiction, for example
  "Unlike a resumed run, a fresh request gets a new budget". Each sentence is checked separately, which
  limits this.
- An answer runs to the end of its line or wrapped list item. Advice in a separate paragraph below the
  entry is not part of it.
