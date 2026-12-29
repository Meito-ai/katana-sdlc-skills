# Reproducing a bug

Follow the bug report's steps and record what happened. Reproduction stops at **where** the wrong
behaviour shows; root cause analysis and fixing belong to `implement-issue`. Leave repository files
and git history clean when finished.

## 1. Run the reported path

- In a factory repo, run in the checkout of the repo where the reported path starts. If that repo is
  unavailable on disk, record `not run` naming it. If an unchanged dependency is stopped or missing,
  note it as an evidence gap.
- Use the cheapest reliable way that exercises the real reported path: an existing test, a project
  runbook, a CLI command, a direct interface call from a scratch script, or a query. Keep scratch files and
  temporary data outside the repository, in a new folder of the system's temporary directory
  (`node -p "os.tmpdir()"` prints it).
- Record the exact command or steps run, the environment, and the observed output vs expected output.

## 2. Clean up

Stop any processes you started and remove your temporary folder. Confirm `git status --porcelain`
matches the starting state.

## 3. Classify the outcome

- **Confirmed**: observed output contradicts expected output; note the entry point and interface
  where the wrong behaviour first appears.
- **Not run**: a required service, account, credential, repo, or data set is unreachable. Name the
  unreachable system, command, and error seen.
- **Insufficient detail**: the steps cannot be run as written. List each missing fact and how to
  obtain it.
- **Failed**: the steps ran and behaved correctly. Record what was tried, in what environment, and
  every condition that may differ from the reporter's.

## Triage notes (when not confirmed)

For `failed` or `insufficient detail`:

```markdown
## Triage notes

**Reproduction:** <failed | insufficient detail>, <date>. <what was tried and environment>

**What we've established so far:**
- <fact, with its source>

**What we still need from you:**
- <specific question naming the missing fact and how to check it>
```

For `not run`, ask nothing about the outage; end with **Next steps**:

```markdown
## Triage notes

**Reproduction:** not run, <date>. <what was tried and environment>

**What we've established so far:**
- <fact, with its source>

**Next steps:**
- Retry reproduction once <unreachable system> is back.
- Or give a go-ahead to build without a confirmed reproduction.
```
