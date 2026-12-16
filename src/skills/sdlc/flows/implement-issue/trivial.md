# Trivial changes

Applies on `ready: trivial` (`base` = branch base).

Run steps 3–4 (branch has no key), implement and commit. Use step 7 and one fresh
verification round (passing `verification-map` when configured if E2E runs). Supply the intended
outcome as a criterion. If there is no visible behavior, skip E2E and use the scripted report as
`verification`; omit `issue` and `prd` for the review.

If a check or scenario fails, any Important or decision-needed finding remains, or behavior changes,
stop and route to spec or bug intake. Otherwise run step 9 with the `draft` that step 8's
`rounds.mjs route` printed, without `closing-reference` and with
`triage-line: Trivial: <what changed and why it touches no behaviour>`.
