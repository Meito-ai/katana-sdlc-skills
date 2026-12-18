# Significant decisions and focused formal models

Read during step 3 whenever the build makes a significant in-scope choice or considers adding a
focused formal model.

## Recording significant implementation choices

When the build applies a significant `(implementer)` decision (a choice meeting
[significance.md](significance.md), including `state interaction`), keep the existing
`Decided: <question> -> <answer> (implementer)` trailer and record its structured evidence in the
same commit message (and under **Significant decisions** in the build report):

```text
Significant-Decision: <choice made>
Alternatives: <option A> | <option B>
Trade-offs: <costs and benefits of the chosen approach>
Evidence: <test or check proving the behaviour at this commit>
```

When repository `adr-conventions` classify an order-sensitive, retry, interruption or
concurrent-change choice as routine, keep the routine trailer and still name the affected
operations and interaction risk.

## Focused formal model (optional)

You may independently add a focused formal model during the build **only** when all three hold:

1. You identify a **specific rule at risk** (such as an ordering, retry, interruption or concurrency
   invariant).
2. You explain **what ordinary tests and other verification methods leave uncertain** (the
   verification gap).
3. You show **how modelling that rule adds meaningful coverage** (such as checking every permitted
   event ordering within stated bounds).

If ordinary checks and tests already answer the question, **skip the model**. Keep **executable
sequence tests** in the normal test suite in either case.

When a formal model is added or used, record it in the commit message and under **Significant
decisions** in the build report with every required field:

```text
Formal-Model: <model name and tool>
Rule: <specific rule at risk>
Failure: <failure mode prevented>
Verification-Gap: <why ordinary tests or other checks were insufficient>
Model-Advantage: <what the model could check more effectively and why>
Assumptions: <stated assumptions>
Bounds: <state/step bounds explored>
Results: <actual checker result at this commit>
Limitations: <what the model does not cover>
Remaining-Uncertainty: <what executable tests still need to verify in the implementation>
Sequence-Tests: <executable sequence test paths and covered sequences>
```

Check evidence against current commits before reporting. If evidence is missing or stale after a
later edit, recover or rerun the check or model before claiming verification.
