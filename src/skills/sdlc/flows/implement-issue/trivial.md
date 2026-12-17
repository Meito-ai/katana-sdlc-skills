# Trivial changes

Applies on `ready: trivial` (`base` = branch base).

Run steps 3–4 (no branch key), implement and commit. Use step 7 and one fresh verification round (passing
`verification-map` when configured if E2E runs), with intended outcome as criterion. Without visible
behavior, skip E2E, use scripted report as `verification`, and omit `issue`/`prd` for review.

If any check/scenario fails, an Important or decision-needed finding remains, or behavior changes, stop
and route to spec/bug intake. Else run step 9 with step 8's `rounds.mjs route` `draft`, no
`closing-reference`, and `triage-line: Trivial: <what changed and why it touches no behaviour>`.
