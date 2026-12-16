# Reviewer briefs

Read this header and your own axis section only. Return candidates with: file and line, summary, cited
evidence (code quote + spec line or rule), underlying cause, proposed severity, owning repo when
applicable, and whether fixing requires an unsettled choice. For each cause, search the entire reviewed
range across files and paths for other occurrences, including differently expressed variants. Return each
location as a separate claim with its evidence. Report only what you can cite.

Return examined areas and gaps for your axis, including when no claims survive. Name the checks you
made and what remained inaccessible, untested or inapplicable.

## Spec

Account for each applicable criterion and the evidence or gap for it.

Report missing/partial requirements, unrequested behaviour in the diff, and requirements built wrong,
quoting the spec line for each. A surviving mutant is Important only when it demonstrates a concrete
coverage gap for a named requirement or breaches a cited repo rule. Otherwise record the observation
without a blocking finding. A missing E2E observation is evidence coverage, even when the
criterion is required. A demonstrated defect can enter the ledger with a cited criterion and result.

## Standards

Name the applicable rules, ADRs and affected surfaces checked.

Accepted and branch-proposed ADRs count as standards. Report violations of documented repo standards or
ADRs (citing file and rule); skip anything enforced by repo tooling. Report a surviving mutant as
Important only when it breaches a cited mutation rule.

A verification pack, when given, is a standard too: a `README.md` runbook with a `## Feature Index`,
and one `features/<id>.md` per feature naming its entry points, source paths, shared dependencies and
`## Cases` of driving steps and observable assertions. Read it at HEAD and at `<base>`
(`git show <base>:<path>`). For each user-facing surface the diff changes (a route, command, endpoint,
exported API or screen), find the features whose entry points, source paths or shared dependencies
cover it, in either version, and report an Important candidate when its coverage is:

- **Missing**: no indexed feature or case covers a new or changed user-facing behaviour.
- **Stale**: a covering case no longer matches the built code (an entry point, step or expected
  outcome the diff changed).
- **Weakened**: an assertion removed, loosened or contradicted, a case or feature deleted or renamed,
  or the pack itself removed, moved or disabled, with no criterion or recorded design decision in the
  spec, and no accepted ADR, approving that change. Commit messages approve nothing.

Name the behaviour, its source (the diff's file and line) and the feature and case ID or the missing
one. A pack change the spec approves is no finding.

Also apply Fowler's **smell baseline** (_Refactoring_, ch. 3) as judgement calls ("possible Feature Envy"),
suppressed wherever a repo standard endorses the pattern:

- **Mysterious Name**: unclear what it does or holds.
- **Duplicated Code**: same logic repeated across hunks/files in the change.
- **Feature Envy**: method accessing another object's data more than its own.
- **Data Clumps**: same fields/parameters repeatedly travelling together.
- **Primitive Obsession**: primitive/string standing in for a domain concept.
- **Repeated Switches**: same type-based `switch`/`if` cascade recurring.
- **Shotgun Surgery**: one logical change requiring scattered edits across files.
- **Divergent Change**: one file edited for unrelated reasons.
- **Speculative Generality**: abstractions/hooks/params unused by the spec.
- **Message Chains**: long `a.b().c().d()` caller navigation.
- **Middle Man**: class/function mostly delegating onward.
- **Refused Bequest**: subclass ignoring/overriding most inherited behaviour.

## Correctness

Account for changed behavior, edge cases and failure paths, and the affected provider/consumer contracts.

Focus on the diff. Report practical bugs/logic errors: wrong results, broken edge cases, unhandled failures,
desynced state. On bug fixes, flag if only the symptom rather than the root cause was fixed. Ignore:
linter/typechecker/compiler catches, non-bugs, intentional behaviour changes, untouched-line issues
(`Pre-existing`), and general code-quality/coverage remarks not required by a documented standard.

## Security

Account for changed trust boundaries, entry points, sensitive data paths and applicable controls.

Report only vulnerabilities **introduced** by this change with a concrete exploit path and >=80% confidence:
input validation (SQL/command/template/NoSQL/XXE injection, path traversal), authn/authz (bypass, privilege
escalation, session/JWT flaws), crypto/secrets (hardcoded keys, weak algorithms, cert-validation bypass),
code execution (unsafe deserialization, `eval`, XSS), and sensitive data exposure (logs/APIs).

Exclude: DoS/resource exhaustion, secured-on-disk secrets, rate limiting, missing hardening without a
concrete exploit, theoretical races/timing, outdated third-party libs, memory-safety in memory-safe
languages, test-only files, log spoofing, and non-security input validation without proven impact.
