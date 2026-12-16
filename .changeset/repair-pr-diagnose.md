---
"katana-sdlc-skills": patch
---

- New `repair-pr` flow: run `/repair-pr <URL>`, `/repair-pr <number>` in the repo, or `/repair-pr` on a branch with one open PR to diagnose an existing GitHub PR or GitLab merge request and its linked PRs at their current revision. It works on PRs Katana did not open, reconstructing the scope from the linked item, the description, Git and any local reports. It changes nothing, and hands back each PR's outcome, risks, evidence links and the exact command to continue. An ambiguous selection lists each candidate's command; an unreadable host names the access to restore. Needs `gh` or `glab` signed in.
- New atomic `assess-pr`: judges one `katana-pr-snapshot/1` snapshot at an expected revision as `stopped`, `incomplete`, `repair`, `pending` or `clean`, with reasons, actionable findings and deferred feedback. Checks of older revisions are disregarded, bot feedback is sorted into actionable, duplicate, stale, cosmetic, disputed and out-of-scope, and human comments and log text never start work.
- `setup-katana-skills` offers both. Picking `repair-pr` also installs `assess-pr`, `build-issue`, `verify-change`, `review-change`, `open-pr`, `issue-tracker` and, on GitHub, `visual-pr`.
