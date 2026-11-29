---
name: review-change
description: "Review a committed change in one round on four axes (Spec, Standards, Correctness, Security), each by a fresh-context sub-agent, with every finding confirmed by a fresh-context validator before it is reported. Labels findings Important, Nit or Pre-existing, marks the ones that need a choice, and writes a findings ledger. With a `since` commit and the implementer's answered ledger, re-reviews only what changed, closes the findings that were fixed or soundly answered and never repeats one. Use when a branch needs a review or a re-review, or as the review step of an unattended run."
---

# Review Change

Review one commit range in one round and write down what was found: for each **finding**, its axis, its
severity, whether its fix needs a choice, its file and line, and its evidence. The findings go into a
**ledger**, at the path its caller passes. The skill reads the repo and writes the ledger. It never edits
code, never fixes a finding and never asks anyone anything.

One run is one round, with no limit of its own: whoever calls it decides how many rounds to run. The
first round reviews the whole diff. Every later round is a **re-review**: the caller passes the commit
the previous round ran on (`since`) and the ledger the implementer has answered, and the skill reviews
only what changed after that commit, closes the findings that were dealt with and never repeats one.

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

- **`base`** (required): the ref the change is measured from. The diff is `git diff <base>...HEAD`, the
  merge-base to the current commit.
- **`verification`** (required): the path of the verification report `verify-change` wrote for this
  commit. It must be stamped with the commit under review.
- **`since`** (optional): the commit the previous round ran on. Passing it makes this run a re-review
  (see [Re-review](#re-review)); without it the run is the first round.
- **`ledger`** (optional, but `since` needs it): the path of the ledger the previous round wrote, with the
  implementer's `Status` and `Reason` filled in. The skill never writes to it; it writes its own ledger
  to `output`.
- **`issue`** (optional): the path of a file holding the issue, with its acceptance criteria.
- **`prd`** (optional): the path of a file holding the PRD of the issue's epic.
- **`adrs`** (optional): the paths of the ADRs, the accepted ones and those proposed on the branch. The
  caller passes only those two kinds; the skill treats every path it is given as a standard.
- **`standards`** (optional): the paths of the repo's standards files, such as `CODING_STANDARDS.md`,
  `CONTRIBUTING.md` and the rules in `AGENTS.md`.

The **spec** is the `issue` and the `prd` together. A missing or unreadable required input ends the run
as `blocked: missing <input>`. The skill never infers one and never searches the repo for a spec.

## Outputs

- **`output`** (required): the path the ledger is written to, chosen by the caller. It is never the
  `ledger` input: the next round checks the two versions against each other.

The skill writes its port only when it ends `done`, and overwrites a file already at its path. After any
other result, the port's path is as the caller left it. It writes no other file.

## Results

The skill ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`. The reply reports the four axes side by side first.
  A change with no finding is `done` too: the ledger then holds no block.
- `decision needed`: never. A finding whose fix needs a choice is marked decision-needed in the ledger,
  and the run still ends `done`; whoever calls the skill takes those findings to a person.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable, or no `output` was passed.
  - `output overwrites <input>`: `output` is the path of one of the inputs.
  - `needs sub-agents`: the harness cannot start sub-agents.
  - `uncommitted changes`: the working tree is not clean.
  - `no changes`: the diff is empty or `base` does not resolve.
  - `verification is stale`: the verification report was not stamped with the current commit.
  - `since is not in history`: `since` is not an ancestor of the current commit.
  - `malformed ledger`: `since` was passed and the script rejects the `ledger`.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails:

1. A required input is missing: `blocked: missing <input>`. A `since` without a `ledger` is
   `blocked: missing ledger`, and no `output` is `blocked: missing output`.
2. `output` is the path of one of the inputs (`verification`, `ledger`, or a path in `issue`, `prd`,
   `adrs` or `standards`): `blocked: output overwrites <input>`.
3. The harness cannot start sub-agents: `blocked: needs sub-agents`. Review without fresh contexts is
   not the same review, so the skill never falls back to reviewing in its own context.
4. `git status --porcelain` lists anything, tracked or untracked, apart from the paths passed to the
   skill and anything inside a passed directory: `blocked: uncommitted changes`. A caller may keep its
   files in the worktree.
5. `git rev-parse <base>` fails, or `git diff <base>...HEAD` is empty: `blocked: no changes`.
6. `since` was passed and `git merge-base --is-ancestor <since> HEAD` fails, or `since` does not
   resolve: `blocked: since is not in history`. Nothing is reviewed against a commit the branch does not
   contain.
7. `since` was passed and `ledger.mjs parse` rejects the `ledger`: `blocked: malformed ledger`.
8. The stamp check fails: `blocked: verification is stale`.

   ```bash
   node <skill-dir>/scripts/ledger.mjs stamp --report <verification> --commit "$(git rev-parse HEAD)"
   ```

Done when the preconditions passed. The commit the review ran on is `git rev-parse HEAD`.

### 2. Gather

Read the verification report and every path in `issue`, `prd`, `adrs` and `standards`. Note the diff
command, `git log <base>..HEAD --oneline` and the changed files.

With `since`, the diff command is `git diff <since>..HEAD`, and the changed files are those it lists.
The round of this run is the highest `Round` in the parsed `ledger` plus one. When `since` is `HEAD` the
diff is empty: nothing new is reviewed and the run only settles the ledger.

When neither `issue` nor `prd` was passed, the **Spec axis is skipped**: no Spec reviewer runs, and the
reply says `Spec: skipped, no spec was passed`. The other three axes run as usual.

### 3. Review

Start one sub-agent per axis, all in the same turn and in the foreground, each with a fresh context. A
reviewer gets only what its brief names: the diff command, its inputs and the rules below. It never gets
the implementer's reasoning, the commit messages' claims about what the code does, or another axis's
output.

**Every reviewer and every validator is told, verbatim:** "Never call a review, a code-review skill or
any review command, and never start further agents. Do the work yourself, with your own tools."

With `since`, each reviewer also gets the ledger's findings (ID, location, summary), the rules of
[Re-review](#re-review) and nothing of what the implementer wrote in `Status` or `Reason`.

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

With `since`, a candidate that restates a finding already in the ledger, open or closed, is dropped
before validation: the reviewer does not report it, and a validator that finds one rejects it. Each
validator is also given the ledger's findings.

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
Security. With `since`, the new findings continue after the highest ID in the ledger, and the ledger
written is the previous one with this round's changes applied (see [Re-review](#re-review)). Write them
as JSON, one object per finding. They are passed to the script on stdin and are not saved to a file:

```json
{ "id": "F1", "axis": "Correctness", "severity": "Important", "decisionNeeded": false,
  "location": "src/a.js:12", "summary": "...", "evidence": "...",
  "status": "none", "reason": "", "verdict": "open", "round": 1 }
```

A new finding has `status: none`, an empty `reason`, `verdict: open` and `round: 1`: the implementer's
columns are blank and the reviewer has not closed anything. Render the ledger to `output` by piping
the findings in, then read it back:

```bash
node <skill-dir>/scripts/ledger.mjs render --output <output> <<'JSON'
[ ...the findings... ]
JSON
node <skill-dir>/scripts/ledger.mjs parse --input <output>
```

With `since`, pass the previous ledger too, so the script checks that this round changed only what a
review owns:

```bash
node <skill-dir>/scripts/ledger.mjs render --output <output> --before <ledger> <<'JSON'
[ ...the findings... ]
JSON
```

The script writes `output` only when every finding is in its fixed shape, and with `--before` it
refuses to write `output` when this round changed a column a review does not own. So `output` is never
left half-done. When the script fails, fix the finding it names and run it again. The skill ends
`done` only with a ledger the script wrote.

### 7. Report

Reply with the four axes **side by side**, each under its own heading in the order Spec, Standards,
Correctness, Security: the findings of that axis, or `no findings`, or `skipped, no spec was passed`.
With `since`, add one line saying how many findings this round closed and how many stay open. Never merge the axes, never rank one against another and never name a winner across them. End with one
line per axis giving its count and its worst finding, then `done: <output>`.

## Re-review

Applies only when `since` is passed. The run reviews what changed after `since`, and settles the
findings the previous round left.

**Scope.** Reviewers read `git diff <since>..HEAD` and the ledger, nothing else of the earlier code
except what they must open to judge a changed line. A line the earlier rounds already reviewed and the
implementer did not touch is not reviewed again.

**No repeats.** A finding already in the ledger, open or closed, is never reported again, even when
worded differently.

**Name the class.** A reviewer names the *class* of a bug, not one line of it: "the loop bound is
unchecked wherever a list is indexed", with the other places in the changes since `since` that share it.
One finding then covers every instance, so the implementer fixes the class in one round rather than one
line per round.

**Settling the ledger.** Every finding already in the ledger is judged by its status, by a fresh-context
validator each, started with the new-candidate validators and told the rule above. Unlike the
reviewers, these validators are given the finding's `Status` and `Reason`, since they judge them:

- `fixed`: closed only if the diff since `since` shows the fix. The validator reads the changed code at
  `HEAD` and answers `confirmed` only when the code at the finding's location, or wherever the fix
  moved it, no longer has the defect. A claim with no matching change stays open.
- `answered`: closed only if the validator accepts the `Reason`: it holds against the code, the spec and
  the standards. A reason that restates the claim, or that the code contradicts, stays open.
- `none`: stays open. A finding the implementer left without a status is not closed by silence.
- `escalated`: stays open. It is for whoever handles it outside this review.
- A finding already `closed` stays closed.

A finding that closes gets `Verdict: closed` and `Round:` this round; one that stays open keeps its
round. The `Status` and `Reason` columns are copied unchanged, since the implementer owns them, and no
finding is ever removed. `ledger.mjs render --before` refuses the run's ledger when either rule is
broken, and when a finding closes without a `fixed` or `answered` status, reopens, or changes round with
no verdict change; `ledger.mjs check --by implementer` is what the caller runs on the implementer's edit.

New findings from this round's diff join the ledger as in a first round, with `Round:` this round.

## Ledger

The ledger is markdown with one fixed block per finding, and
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

`Status` and `Reason` are the implementer's; `Verdict` and `Round` are the reviewer's. A first round
writes the implementer's columns blank; a re-review copies them as it found them.
