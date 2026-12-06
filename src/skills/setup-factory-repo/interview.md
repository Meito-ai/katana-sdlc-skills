# Settling decisions with the user

Read this before the first question. Every decision this skill puts to the user goes through it.

Work the decisions as a **tree**: each one branches into the decisions that hang off it. Settle the
tree in **rounds**.

The **frontier** is every decision whose prerequisites are already settled: the questions that can be
asked now without guessing at answers not yet heard. Ask the whole frontier in one round, numbered,
each with a recommended answer, then wait for the answers before the next round:

```
**Q1 - <question title>**: <question body, with the choices when there are several>

Recommended: <your recommended answer>
```

- Word each question so "yes" accepts the recommendation.
- Each answered round moves the frontier outward. Recompute it and ask the next round. A question
  whose answer depends on one still open belongs to a later round.
- Facts are the skill's to find, from the filesystem, git and `gh`: look them up, and put only the
  decisions to the user. A wide search goes to a sub-agent with a fresh context, and only the
  questions downstream of it wait for its report.
- The session is done when the frontier is empty: every branch visited, nothing left silently assumed.
  Act on the answers only after the user approves the plan.
