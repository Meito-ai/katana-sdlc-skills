---
name: review-change
description: "Review a committed change in one round, each finding confirmed by a fresh-context validator, and write a findings ledger. Use when a branch needs a review or a re-review."
metadata:
  adapted-from: "https://github.com/mattpocock/skills (code-review skill); https://github.com/anthropics/claude-plugins-official (code-review plugin); https://github.com/anthropics/claude-code-security-review (security-review)"
  adapted-license: "MIT, Matt Pocock, see LICENSE-mattpocock-skills; Apache-2.0, Anthropic, see LICENSE-anthropic-code-review; MIT, Anthropic, see LICENSE-anthropic-security-review. The material was changed."
---

# Review Change

Review one commit range on four axes and write each confirmed **finding** into a **ledger** at the path
its caller passes. Fixing the findings is the implementer's job.

One run is one round, and its caller decides how many to run. A later round is a **re-review**: the
caller passes the commit the previous round ran on (`since`) and the ledger the implementer has answered.
When `since` is passed, read [re-review.md](re-review.md) before step 1: it changes steps 1 to 4, 6 and 7.

## Inputs

- **`base`** (required): the ref the change is measured from. The diff is `git diff <base>...HEAD`, the
  merge-base to the current commit.
- **`verification`** (required): the path of the verification report `verify-change` wrote for this
  commit. It must be stamped with the commit under review.
- **`since`** (optional): the commit the previous round ran on. Passing it makes this run a re-review
  (see [re-review.md](re-review.md)); without it the run is the first round.
- **`ledger`** (optional, but `since` needs it): the path of the ledger the previous round wrote, with the
  implementer's `Status` and `Reason` filled in.
- **`issue`** (optional): inline text or path of a file holding the issue, with its acceptance criteria.
- **`prd`** (optional): inline text or path of a file holding the PRD of the issue's epic.
- **`adrs`** (optional): the paths of the ADRs, the accepted ones and those proposed on the branch. The
  caller passes only those two kinds; the skill treats every path it is given as a standard.
- **`standards`** (optional): the paths of the repo's standards files, such as `CODING_STANDARDS.md`,
  `CONTRIBUTING.md` and the rules in `AGENTS.md`.

The **spec** is the `issue` and the `prd` together. A missing or unreadable required input ends the run
as `blocked: missing <input>`. The spec comes from these inputs alone.

## Outputs

- **`output`** (required): the path the ledger is written to, chosen by the caller. It is a path other
  than the `ledger` input: the next round checks the two versions against each other.

Writes its ports only on `done`, overwriting any file there, and no other file.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`. The reply reports the four axes side by side first.
  A change with no finding is `done` too: the ledger holds no block. Route on its `Outcome:` line
  ([ledger.md](ledger.md)).
- `decision needed`: none. A finding whose fix needs a choice is marked decision-needed in the ledger,
  and the run still ends `done`; whoever calls the skill takes those findings to a person.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable, or no `output` was passed.
  - `output overwrites <input>`: `output` is the path of one of the inputs.
  - `needs sub-agents`: the harness cannot start sub-agents.
  - `uncommitted changes`: the working tree is not clean.
  - `no changes`: the diff is empty or `base` does not resolve.
  - `verification is stale`: the verification report was not stamped with the current commit.
  - `since is not in history`: `since` is not an ancestor of the current commit.
  - `malformed ledger`: `since` was passed and the script rejects the `ledger`, or its `Outcome:` line
    disagrees with its findings.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails:

1. A required input is missing: `blocked: missing <input>`. A `since` without a `ledger` is
   `blocked: missing ledger`, and no `output` is `blocked: missing output`.
2. `output` is the path of an input file (`verification`, `ledger`, or a file path in `issue`, `prd`,
   `adrs` or `standards`): `blocked: output overwrites <input>`.
3. The harness cannot start sub-agents: `blocked: needs sub-agents`. The skill never falls back to
   reviewing in its own context.
4. `git status --porcelain` lists anything, tracked or untracked, apart from the paths passed to the
   skill and anything inside a passed directory: `blocked: uncommitted changes`.
5. `git rev-parse <base>` fails, or `git diff <base>...HEAD` is empty: `blocked: no changes`.
6. `since` was passed: the two checks of [re-review.md](re-review.md), in its order.
7. The stamp check fails: `blocked: verification is stale`.

   ```bash
   node <skill-dir>/scripts/ledger.mjs stamp --report <verification> --commit "$(git rev-parse HEAD)"
   ```

### 2. Gather

Read the verification report, `issue`, `prd`, and every path in `adrs` and `standards`. Note the diff
command, `git log <base>..HEAD --oneline` and the changed files.

When neither `issue` nor `prd` was passed, the **Spec axis is skipped**: no Spec reviewer runs, and the
reply says `Spec: skipped, no spec was passed`.

### 3. Review

Start one sub-agent per axis, all in the same turn and in the foreground, each with a fresh context. A
reviewer gets only what its brief names: the diff command, its inputs, the rule below, and the absolute
path `<skill-dir>/reviewers.md` (`<skill-dir>` is the directory holding this `SKILL.md`) with its axis's
heading. It reads the opening section of
[reviewers.md](reviewers.md) and its axis's section: what to report, and in what shape. The implementer's
reasoning, the commit messages' claims about what the code does and another axis's output stay out of it.

**Every reviewer and every validator is told, verbatim:** "Never call a review, a code-review skill or
any review command, and never start further agents. Do the work yourself, with your own tools."

- **Spec reviewer.** Inputs: the spec and the verification report.
- **Standards reviewer.** Inputs: the `standards` files and the `adrs`.
- **Correctness reviewer.** Inputs: the diff and the verification report.
- **Security reviewer.** Inputs: the diff.

Done when every started reviewer has returned.

### 4. Validate

Start one validator per candidate finding, all in the same turn, each with a fresh context, each told the
rule above. A validator gets the one candidate, its file and line, and the spec line or rule it cites;
the reviewer's other candidates and its reasoning stay out of its brief. It checks the claim against the
file at `HEAD`: the code at that line, and the spec line or rule it cites, say what the finding says. It
answers `confirmed` or `rejected` with one line of why, and for a confirmed finding it says whether the
line was touched by the diff.

A finding is reported only when its validator confirmed it, and a rejected candidate appears nowhere.
One validator's word is final; there is no vote.

Done when every candidate is `confirmed` or `rejected`.

### 5. Triage

For each confirmed finding:

1. **Drop style and cleanup.** A finding that is only about style, naming, formatting, structure or
   cleanup is dropped, unless a documented standard (a file from `standards`, an ADR, a rule of the repo)
   requires it and the finding cites it. A smell from the baseline is dropped unless its validator named
   a concrete harm in this change, such as duplicated logic that has already drifted apart, and one that
   stays is at most a `Nit`.
2. **Label it** with exactly one severity:
   - `Important`: a bug a user will hit, a requirement missing or built wrong, a breach of a documented
     standard or an accepted ADR, or an exploitable vulnerability. It blocks the change.
   - `Nit`: real and small, and the change is acceptable without it.
   - `Pre-existing`: real, but on lines the change did not touch. It is reported for information only.
3. **Mark decision-needed** when its fix needs a choice that the issue's acceptance criteria, the
   accepted ADRs and the standards do not settle: two fixes that differ in behaviour, an interface or a
   trade-off nobody decided. With no spec passed, the ADRs and the standards alone decide.

Then keep the five most useful `Nit`s and drop the rest. The limit is five per round across all axes; the reply says how many were dropped.

### 6. Ledger

Give the surviving findings the IDs `F1`, `F2`, ... in the order Spec, Standards, Correctness,
Security. Write them as JSON, one object per finding. They are passed to the script on stdin and are not
saved to a file:

```json
{ "id": "F1", "axis": "Correctness", "severity": "Important", "decisionNeeded": false,
  "location": "src/a.js:12", "summary": "...", "evidence": "...",
  "status": "none", "reason": "", "verdict": "open", "round": 1 }
```

A new finding has `status: none`, an empty `reason`, `verdict: open` and `round: 1`. Render the ledger to `output` by piping
the findings in, then read it back:

```bash
node <skill-dir>/scripts/ledger.mjs render --output <output> <<'JSON'
[ ...the findings... ]
JSON
node <skill-dir>/scripts/ledger.mjs parse --input <output>
```

The script writes `output` only when every finding is in its fixed shape; when it fails, fix the finding
it names and run it again. The skill ends `done` only with a ledger the script wrote, whose markdown form
is in [ledger.md](ledger.md).

### 7. Report

Reply with the four axes **side by side**, with no ranking or winner across axes, each under its own
heading in the order Spec, Standards, Correctness, Security: the findings of that axis, or `no findings`,
or `skipped, no spec was passed`. End with one line per axis
giving its count and its worst finding, then `done: <output>`.
