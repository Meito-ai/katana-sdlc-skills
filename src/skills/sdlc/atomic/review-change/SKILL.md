---
name: review-change
description: "Review a committed change in one round on four axes (Spec, Standards, Correctness, Security), each by a fresh-context sub-agent, with every finding confirmed by a fresh-context validator before it is reported. Labels findings Important, Nit or Pre-existing, marks the ones that need a choice, and writes a findings ledger. Use when a branch needs a review, or as the review step of an unattended run."
---

# Review Change

Review one commit range in one round and write down what was found: for each **finding**, its axis, its
severity, whether its fix needs a choice, its file and line, and its evidence. The findings go into a
**ledger** in the run directory. The skill reads the repo and writes the ledger. It never edits code,
never fixes a finding and never asks anyone anything.

One run is one round, with no limit of its own: whoever calls it decides how many rounds to run.

Adapted from three upstream reviews, each under its own licence (kept beside this file):

- the two-axis design, the smell baseline and the rule never to rank across axes, from `code-review` in
  [`mattpocock/skills`](https://github.com/mattpocock/skills) (MIT, `LICENSE-mattpocock-skills`);
- the bug reviewer, the per-finding validation and the false-positive list, from the `code-review` plugin
  of [`anthropics/claude-plugins-official`](https://github.com/anthropics/claude-plugins-official)
  (Apache-2.0, `LICENSE-anthropic-code-review`);
- the security categories, hard exclusions and confidence bar, from `security-review` in
  [`anthropics/claude-code-security-review`](https://github.com/anthropics/claude-code-security-review)
  (MIT, `LICENSE-anthropic-security-review`).

The material was changed.

## Inputs

- **`run-dir`** (required): the directory the caller passes for this skill's files. The skill writes
  `<run-dir>/review-change/` and nothing else.
- **`base`** (required): the ref the change is measured from. The diff is `git diff <base>...HEAD`, the
  merge-base to the current commit.
- **`verification`** (required): the path of the verification report `verify-change` wrote for this
  commit. It must be stamped with the commit under review.
- **`issue`** (optional): the path of a file holding the issue, with its acceptance criteria.
- **`prd`** (optional): the path of a file holding the PRD of the issue's epic.
- **`adrs`** (optional): the paths of the ADRs, the accepted ones and those proposed on the branch. The
  caller passes only those two kinds; the skill treats every path it is given as a standard.
- **`standards`** (optional): the paths of the repo's standards files, such as `CODING_STANDARDS.md`,
  `CONTRIBUTING.md` and the rules in `AGENTS.md`.

The **spec** is the `issue` and the `prd` together. A missing or unreadable required input ends the run
as `blocked: missing <input>`. The skill never infers one and never searches the repo for a spec.

## Results

The skill ends with exactly one result, as the last line of its reply.

- `done`: `done: <run-dir>/review-change/ledger.md`. The reply reports the four axes side by side first.
  A change with no finding is `done` too: the ledger then holds no block.
- `decision needed`: never. A finding whose fix needs a choice is marked decision-needed in the ledger,
  and the run still ends `done`; whoever calls the skill takes those findings to a person.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable.
  - `needs sub-agents`: the harness cannot start sub-agents.
  - `uncommitted changes`: the working tree is not clean.
  - `no changes`: the diff is empty or `base` does not resolve.
  - `verification is stale`: the verification report was not stamped with the current commit.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails:

1. A required input is missing: `blocked: missing <input>`.
2. The harness cannot start sub-agents: `blocked: needs sub-agents`. Review without fresh contexts is
   not the same review, so the skill never falls back to reviewing in its own context.
3. `git status --porcelain` lists anything, tracked or untracked, apart from the run directory itself:
   `blocked: uncommitted changes`.
4. `git rev-parse <base>` fails, or `git diff <base>...HEAD` is empty: `blocked: no changes`.
5. The stamp check fails: `blocked: verification is stale`.

   ```bash
   node <skill-dir>/scripts/ledger.mjs stamp --report <verification> --commit "$(git rev-parse HEAD)"
   ```

Done when the five preconditions passed. The commit the review ran on is `git rev-parse HEAD`.

### 2. Gather

Read the verification report and every path in `issue`, `prd`, `adrs` and `standards`. Note the diff
command, `git log <base>..HEAD --oneline` and the changed files.

When neither `issue` nor `prd` was passed, the **Spec axis is skipped**: no Spec reviewer runs, and the
reply says `Spec: skipped, no spec was passed`. The other three axes run as usual.

### 3. Review

Start one sub-agent per axis, all in the same turn and in the foreground, each with a fresh context. A
reviewer gets only what its brief names: the diff command, its inputs and the rules below. It never gets
the implementer's reasoning, the commit messages' claims about what the code does, or another axis's
output.

**Every reviewer and every validator is told, verbatim:** "Never call a review, a code-review skill or
any review command, and never start further agents. Do the work yourself, with your own tools."

Each reviewer returns candidate findings, each with: file and line, a summary, evidence (a quote of the
code, and of the spec line or rule it cites), and whether its fix needs a choice the criteria, the
accepted ADRs and the standards do not settle. A reviewer reports nothing it cannot cite.

**Spec reviewer.** Inputs: the spec and the verification report. Report: requirements missing or only
partly built; behaviour in the diff nobody asked for; requirements that look built but are built wrong.
Quote the spec line for each. Where the report records a failing check, a surviving mutant or a gap in
the evidence for a criterion, say which criterion it leaves unshown.

**Standards reviewer.** Inputs: the `standards` files, and the `adrs`. The accepted ADRs, and those
proposed on the branch, are standards: a change that contradicts one breaks a documented standard, and
the finding cites the ADR. Report each place the diff violates a documented standard, citing the file
and the rule. Skip anything the repo's own tooling enforces.

On top of what the repo documents, this axis carries the **smell baseline**, a fixed set of Fowler code
smells (_Refactoring_, ch.3) that applies even when a repo documents nothing. Two rules bind it: a
documented repo standard always wins, so where one endorses something the baseline would flag the smell
is suppressed; and each smell is a judgement call, labelled as one ("possible Feature Envy"), never a
hard violation. Paste the baseline into the reviewer's brief in full, because it has no other access:

- **Mysterious Name**: a name that doesn't reveal what it does or holds.
- **Duplicated Code**: the same logic shape in more than one hunk or file of the change.
- **Feature Envy**: a method that reaches into another object's data more than its own.
- **Data Clumps**: the same few fields or parameters travelling together.
- **Primitive Obsession**: a primitive or string standing in for a domain concept.
- **Repeated Switches**: the same `switch` or `if` cascade on one type, recurring across the change.
- **Shotgun Surgery**: one logical change forcing scattered edits across many files.
- **Divergent Change**: one file edited for several unrelated reasons.
- **Speculative Generality**: abstraction, parameters or hooks for needs the spec does not have.
- **Message Chains**: long `a.b().c().d()` navigation the caller should not depend on.
- **Middle Man**: a class or function that mostly delegates onward.
- **Refused Bequest**: a subclass or implementer that ignores or overrides most of what it inherits.

**Correctness reviewer.** Inputs: the diff and the verification report. Read the changes themselves, not
a tour of the repo. Report bugs and logic errors that will be hit in practice: wrong results, broken
edge cases, unhandled failures, state that goes out of step. On a bug fix, report whether the change
removes the root cause or only the reported symptom. Ignore likely false positives:

- anything a linter, typechecker or compiler would catch, since the checks run separately;
- something that looks like a bug but is not;
- changes in behaviour that are intentional or follow from the broader change;
- real issues on lines the change did not touch (these are `Pre-existing`, see step 5);
- general code-quality remarks, and test coverage, unless a documented standard requires them.

**Security reviewer.** Inputs: the diff. Only vulnerabilities this change **adds**, with a concrete
exploit path and at least 80% confidence; better to miss a theoretical one than to flood the review.
Examine input validation (SQL, command, template, NoSQL and XXE injection, path traversal),
authentication and authorization (bypass, privilege escalation, session and JWT flaws), cryptography and
secrets (hardcoded keys, weak algorithms, certificate-validation bypasses), code execution (unsafe
deserialization, `eval`, XSS) and data exposure (sensitive data logged or leaked through an API).
Hard exclusions, never reported: denial of service and resource exhaustion; secrets stored on disk that
are otherwise secured; rate limiting; missing hardening that is not a concrete vulnerability; theoretical
race and timing issues; outdated third-party libraries; memory-safety issues in memory-safe languages;
files used only by tests; log spoofing; input validation on non-security fields with no proven impact.

Done when every started reviewer has returned.

### 4. Validate

Start one validator per candidate finding, all in the same turn, each with a fresh context, each told
the rule above. A validator gets the one candidate, its file and line, and the spec line or rule it
cites, never the reviewer's other candidates or its reasoning. It checks the claim against the file at
`HEAD`: the code at that line says what the finding says it does, and the cited spec line or rule says
what the finding says it does. It answers `confirmed` or `rejected` with one line of why, and for a
confirmed finding it says whether the line was touched by the diff.

A finding is reported only when its validator confirmed it. A rejected candidate is dropped and appears
nowhere, not in the reply and not in the ledger. There is one validator per finding, and its word is
final; there is no vote.

Done when every candidate is `confirmed` or `rejected`.

### 5. Triage

For each confirmed finding:

1. **Drop style and cleanup.** A finding that is only about style, naming, formatting, structure or
   cleanup is dropped, unless a documented standard (a file from `standards`, an ADR, a rule of the
   repo) requires it and the finding cites it. A smell from the baseline is a judgement call, never a
   documented standard: it is dropped unless its validator named a concrete harm in this change, such as
   duplicated logic that has already drifted apart. A smell that stays is at most a `Nit`.
2. **Label it** with exactly one severity:
   - `Important`: a bug a user will hit, a requirement missing or built wrong, a breach of a documented
     standard or an accepted ADR, or an exploitable vulnerability. It blocks the change.
   - `Nit`: real and small, and the change is acceptable without it.
   - `Pre-existing`: real, but on lines the change did not touch. It is reported and never blocks.
3. **Mark decision-needed** when its fix needs a choice that the issue's acceptance criteria, the
   accepted ADRs and the standards do not settle: two fixes that differ in behaviour, an interface or a
   trade-off nobody decided. A finding whose fix the criteria, an ADR or a standard dictates is not
   decision-needed. With no spec passed there are no criteria to settle it, so the ADRs and the
   standards alone decide.

Then keep the five most useful `Nit`s and drop the rest. The limit is five per round, whichever axes
they come from; the reply says how many were dropped.

### 6. Ledger

Give the surviving findings the IDs `F1`, `F2`, ... in the order Spec, Standards, Correctness,
Security. Write them as JSON to `<run-dir>/review-change/findings.json`, one object per finding:

```json
{ "id": "F1", "axis": "Correctness", "severity": "Important", "decisionNeeded": false,
  "location": "src/a.js:12", "summary": "...", "evidence": "...",
  "status": "none", "reason": "", "verdict": "open", "round": 1 }
```

A new finding has `status: none`, an empty `reason`, `verdict: open` and `round: 1`: the implementer's
columns are blank and the reviewer has not closed anything. Render the ledger and read it back:

```bash
node <skill-dir>/scripts/ledger.mjs render --input <run-dir>/review-change/findings.json > <run-dir>/review-change/ledger.md
node <skill-dir>/scripts/ledger.mjs parse --input <run-dir>/review-change/ledger.md
```

When the script fails, fix the finding it names and run it again. The skill ends `done` only with a
ledger the script parses.

### 7. Report

Reply with the four axes **side by side**, each under its own heading in the order Spec, Standards,
Correctness, Security: the findings of that axis, or `no findings`, or `skipped, no spec was passed`.
Never merge the axes, never rank one against another and never name a winner across them. End with one
line per axis giving its count and its worst finding, then `done: <run-dir>/review-change/ledger.md`.

## Ledger

`<run-dir>/review-change/ledger.md` is markdown with one fixed block per finding, and
[`scripts/ledger.mjs`](scripts/ledger.mjs) is the only thing that writes or reads it:

```
# Review ledger

<!-- katana:review-ledger:v1 -->

## F1
- Axis: Spec | Standards | Correctness | Security
- Severity: Important | Nit | Pre-existing
- Decision needed: yes | no
- Location: <path>:<line> | <path>:<start>-<end>
- Summary: <one line>
- Evidence: <one line: the code, and the spec line or rule it cites>
- Status: none | fixed | answered | escalated
- Reason: <the implementer's reason, empty when none>
- Verdict: open | closed
- Round: <the round that set the verdict>
```

`Status` and `Reason` are the implementer's; `Verdict` and `Round` are the reviewer's. This skill writes
the first round, where the implementer's columns are blank.
