# Converting an existing clone in place

Reached from [`SKILL.md`](SKILL.md). This turns the plain clone at `<repo-root>` into a bare-clone
container without re-cloning. Convert in place when the clone holds expensive local state: large caches,
generated artefacts, a slow install.

`convert.mjs` moves the files and records each phase; you decide with the user when to start, what to
carry over, and when the backup may go. While a conversion is open, `<repo-root>/.bare-conversion/`
holds the original files (`files/`), the record, and a copy of the script. Any session can continue from
there, without this conversation.

## 1. Check

```bash
node "<skill-dir>/scripts/convert.mjs" status "<repo-root>"
```

This changes nothing. Show the user `blockers` and `local`, the files git does not have, and settle every
blocker first. Close editors, terminals and servers that use the repo: Windows refuses to move a folder
in use. For a tracked change the user wants to keep uncommitted, pass `--carry <path>`, once per file.

## 2. Convert

After an explicit yes, from `<repo-root>`:

```bash
node "<skill-dir>/scripts/convert.mjs" run "<repo-root>" [--carry <path>] [--no-workspace]
```

The working tree becomes `<repo-root>/<default-branch>`, with every untracked, ignored and carried file
copied into it. The backup stays. If the skill folder moved with the repo, use the copy in
`.bare-conversion/`; the output prints the full commands.

## 3. Bootstrap, verify, finish

In the new worktree, run this repo's own install and test commands. Only when they pass, and the user
agrees to delete the backup:

```bash
node "<repo-root>/.bare-conversion/convert.mjs" finish "<repo-root>"
```

Add the other worktrees with the [Adding a worktree](SKILL.md#adding-a-worktree) steps.

## Continuing an interrupted conversion

Run `status` from `.bare-conversion/convert.mjs`. It reads the disk and reports the phase, how much is
in the backup, files changed since, and the commands that can come next. Then either `run` continues, or
`rollback` goes back. Both check again before they touch anything.

When one stops at files that differ, two versions exist and neither was changed. Ask the user which to
keep, move the other one out of the way, and run it again. Never delete `.bare-conversion/` by hand while
a conversion is open: it can hold the only copy of the local files.

## Rollback

Possible until `finish`:

```bash
node "<repo-root>/.bare-conversion/convert.mjs" rollback "<repo-root>"
```

It restores the plain clone with its original files. It refuses while the new worktree holds anything the
conversion did not put there, install output included, and lists it. Copy out what the user needs, then
add `--set-aside`: the changed worktree is kept inside `.git/` instead of deleted, and the output says
where. It also refuses once the default branch has new commits or other worktrees exist.
