# 3. The move after merge is a `States:` entry

Status: accepted, 2026-12-27

## Context

Teams differ on what follows a merge: native automation closes the issue, a QA or release step picks it up, or
people move it. Katana already maps its own states to tracker states in `States:`.

## Decision

`merged` is one more optional `States:` entry. No entry keeps closing PR links and native automation.
`merged=<state>` moves the issue once every required PR has merged, and `merged=none` never moves it. Both
make every PR link non-closing.

## Alternatives

- **A separate `After merge:` line**: explicit, but it duplicates the state mapping and adds a line that
  setup, storage and removal would all have to handle.
- **Always move after merge**: would change behaviour for projects that rely on native automation.

## Consequences

Setup's existing mapping questions, validation and **Move an item** cover the new state. Some trackers can
still close an issue through a commit message, a branch name or a manual link, so each adapter names the
setting that turns that off and setup shows it.
