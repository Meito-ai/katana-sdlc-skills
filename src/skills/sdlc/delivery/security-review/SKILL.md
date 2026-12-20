---
name: security-review
description: "Targeted security review of code, config, CI, and dependency changes affecting trust boundaries, access control, secrets, untrusted input, or execution surfaces."
metadata:
  adapted-from: "https://github.com/anthropics/claude-code-security-review"
  adapted-license: "MIT, Anthropic; see LICENSE-anthropic-security-review"
---

# Security Review

Perform a focused security review of the diff against its base ref (and across repos when integrated). Report concrete, exploitable vulnerabilities introduced or exposed by the change; distinguish **blockers** from **advisory notes**.

## When to run

Run whenever a change affects any of:

- Authentication, authorization, session/token handling, or access control checks
- Secrets, credentials, cryptography, TLS/certificate handling, or signature verification
- Sensitive data exposure (PII, tokens, secrets in logs, errors, API responses, or storage)
- Untrusted input handling, database/NoSQL/template queries, path handling, or shell/code execution
- Network endpoints, APIs, webhooks, CORS/CSRF, or cross-service trust boundaries
- CI workflows, infrastructure definitions, container/IAM privileges, or security-sensitive dependencies

Reassess after all fixes, including repairs made for CI or automated PR feedback.

## How to review

1. **Inspect the diff and boundaries.** Read `git diff <base>...HEAD` (for every changed repo in a multi-repo change; commit implementation and fixes first so `HEAD` reflects the change under review, and also inspect working-tree edits if invoked before commit) and inspect surrounding entry points, middleware, auth guards, and callers so you verify actual enforcement rather than assuming it.
2. **Trace attacker-controlled paths.** Check each relevant surface:
   - **Access control & auth:** missing authn/authz checks, broken object/tenant/role isolation (IDOR), privilege escalation, flawed token/session validation.
   - **Injection & execution:** SQL/NoSQL/command/shell/template injection, path traversal, XSS, SSRF, unsafe deserialization, `eval`/dynamic code execution.
   - **Secrets & crypto:** hardcoded keys/tokens, secrets or PII leaked in logs or error payloads, weak algorithms, bypassed TLS or webhook signature checks.
   - **CI, infra & dependencies:** widened workflow/IAM/file permissions, untrusted code execution in CI (`pull_request_target`, unquoted expression injection), risky security-sensitive dependency changes.
3. **Apply a high-confidence bar.** Report only real vulnerabilities with a concrete exploit path (or clearly missing access control on a sensitive endpoint/action) introduced or exposed by this change. Exclude theoretical noise without a concrete path: generic DoS/rate-limiting complaints, test-only fixtures, memory-safety claims in memory-safe languages, and non-security style issues.

## Output

Return a concise prose report (works identically interactively or in a headless worker):

- **Surfaces checked:** which trust boundaries, entry points, or config/dependency files were examined (and any area that could not be verified).
- **Blockers:** each concrete vulnerability with `file:line`, exploit path/impact, and specific fix.
- **Advisory notes:** lower-risk hardening notes that do not block merge (omit if none).
- If none apply, state clearly that no security blockers were found.
