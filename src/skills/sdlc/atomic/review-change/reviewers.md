# Reviewer briefs

Each reviewer reads this opening section and its own axis's section, nothing else of this file.

Return candidate findings, each with: file and line, a summary, evidence (a quote of the code, and of the
spec line or rule it cites), and whether its fix needs a choice the acceptance criteria, the accepted ADRs
and the standards do not settle. Report only what you can cite.

## Spec

Report: requirements missing or only partly built; behaviour in the diff nobody asked for; requirements
that look built but are built wrong. Quote the spec line for each. Where the verification report records a
failing check, a surviving mutant or a gap in the evidence for a criterion, say which criterion it leaves
unshown.

## Standards

The accepted ADRs, and those proposed on the branch, are standards: a change that contradicts one breaks a
documented standard, and the finding cites the ADR. Report each place the diff violates a documented
standard, citing the file and the rule. Skip anything the repo's own tooling enforces.

On top of what the repo documents, this axis carries the **smell baseline**, a fixed set of Fowler code
smells (_Refactoring_, ch.3) that applies even when a repo documents nothing. Two rules bind it: a
documented repo standard always wins, so where one endorses something the baseline would flag the smell is
suppressed; and each smell is a judgement call, labelled as one ("possible Feature Envy"), rather than a
hard violation.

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

## Correctness

Read the changes themselves, not a tour of the repo. Report bugs and logic errors that will be hit in
practice: wrong results, broken edge cases, unhandled failures, state that goes out of step. On a bug fix,
report whether the change removes the root cause or only the reported symptom. Ignore likely false
positives:

- anything a linter, typechecker or compiler would catch, since the checks run separately;
- something that looks like a bug but is not;
- changes in behaviour that are intentional or follow from the broader change;
- real issues on lines the change did not touch (these are reported as `Pre-existing`);
- general code-quality remarks, and test coverage, unless a documented standard requires them.

## Security

Only vulnerabilities this change **adds**, with a concrete exploit path and at least 80% confidence; better
to miss a theoretical one than to flood the review. Examine input validation (SQL, command, template, NoSQL
and XXE injection, path traversal), authentication and authorization (bypass, privilege escalation, session
and JWT flaws), cryptography and secrets (hardcoded keys, weak algorithms, certificate-validation
bypasses), code execution (unsafe deserialization, `eval`, XSS) and data exposure (sensitive data logged or
leaked through an API). Hard exclusions, left out of every report: denial of service and resource
exhaustion; secrets stored on disk that are otherwise secured; rate limiting; missing hardening that is not
a concrete vulnerability; theoretical race and timing issues; outdated third-party libraries; memory-safety
issues in memory-safe languages; files used only by tests; log spoofing; input validation on non-security
fields with no proven impact.
