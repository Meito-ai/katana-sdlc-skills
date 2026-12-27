# 2. Verification runs keep a temporary local ledger

Status: accepted, 2026-12-27

## Context

An end-to-end verification creates issues in a shared workspace. If the session stops, nobody knows which
items it made, and cleaning up by title alone can touch other people's work. Katana skills otherwise keep no
ledgers or run folders.

## Decision

A verification run writes `<git-common-dir>/katana/verify/<run id>.json`, recording each intended write
before it is sent and its verified result after. The run ID is also in each test item's title. The file is
deleted once cleanup is verified. This is the one exception to the no-ledger rule.

## Alternatives

- **A ledger on the tracker**: readable from any machine, but it is one more item to clean up in the
  workspace being protected.
- **No ledger, search by title**: cannot tell a run's own item from one a person edited, and cannot detect a
  create whose response was lost.

## Consequences

Cleanup resumes from any worktree of the same clone, never from the working tree or a commit. From another
machine, a person can find items by run ID but cleans up by hand.
