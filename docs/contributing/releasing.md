# Changesets and releases

Read this before writing a changeset, or when cutting or repairing a release.

## Writing a changeset

Every PR that changes what consumers get carries a changeset: `npm run changeset`, or
`npx changeset --empty` for a PR that releases nothing. CI fails a PR that touches `src/skills/`
without one.

A changeset's text is copied verbatim into `CHANGELOG.md` and the GitHub Release, under a link to its
PR, so it is the release note. The `0.2.0` entries in `CHANGELOG.md` are the reference.

- Write for someone installing the skill, not for a reviewer of the diff.
- Lead with the skill name in backticks: `` `branch-shutdown` now … ``.
- Say what changes for them and what they must do, if anything.
- One changeset per change a user would notice; a PR may carry several.
- Leave out refactors, CI and repo tooling unless they change what a consumer gets.
- More than two points: use a list.

Choose the bump from what upgrading costs a consumer. Consumers pin an exact tag, so no release
reaches them until they reinstall; the bump tells them whether that reinstall asks anything of them.

| Bump | When |
|---|---|
| `minor` | A breaking change to a published skill: removed or renamed, a changed invocation or output contract, or new wiring required in the host repo |
| `patch` | Everything else, **including new skills** and new upstream requirements that `setup-katana-skills` handles itself |
| `major` | Reserved for a deliberate 1.0 |

## Releasing

`package.json` holds the source-of-truth version (changesets owns it); `scripts/sync-apm-version.js`
copies it into `apm.yml`, and CI fails on drift. Nothing is published to npm — `package.json` exists
only because apm mandates a semver `version:` and consumers pin the matching tag.

Releases are automated by `.github/workflows/release.yml` (`changesets/action`). Nobody runs
`npm run version` or tags by hand.

1. After each merge to `main`, the workflow opens or refreshes one **Version Packages** PR from
   `changeset-release/main`. While changesets are pending on `main`, `.claude-plugin/marketplace.json`
   stays aligned to the already-tagged release (`v<current version>`) so consumers installing from
   `main` never hit paths absent from that tag. The Version PR's commit is `npm run version`: bump
   `package.json` and every `apm.yml`, move the install examples' `ref:`, `#vX.Y.Z`, and `@vX.Y.Z`
   pins (README, guides, AGENTS.md, `docs/contributing/`, the skills' Markdown) to the new tag,
   regenerate `.claude-plugin/marketplace.json` from `src/skills/` at the new tag, write `CHANGELOG.md`,
   and `apm install --no-frozen` so the self-references hash the new version. The flag matters: with
   `CI` set and a lockfile present, apm 0.39.x installs as `--frozen`, which refuses the bumped
   skills.
2. **Merge the Version PR when you want to release.** The workflow then tags the merge commit
   `vX.Y.Z` (annotated) and creates the GitHub Release, whose body is that version's
   `CHANGELOG.md` section.

Do not edit the Version PR by hand: the action force-pushes its branch on every push to `main`. To
change the notes, edit or add `.changeset/*.md` files in an ordinary PR.

The workflow authenticates as the `katana-release-bot` GitHub App (secrets `RELEASE_APP_CLIENT_ID`,
`RELEASE_APP_PRIVATE_KEY`; permissions Contents and Pull requests read/write). `GITHUB_TOKEN` will not
do: a PR it opens triggers no workflows, so the required checks never run on the Version PR.

`@changesets/changelog-github` is pinned to an exact version: the `template` in
`.changeset/config.json` that drops the commit and author from each line is experimental upstream
and may change in a patch.

**If the workflow is unavailable**, the same release by hand: on a branch worktree run
`GITHUB_TOKEN="$(gh auth token)" npm run version` (changelog-github looks up each changeset's PR),
commit, open and merge the PR, then in the `main` worktree `git pull --ff-only` and
`git tag -a vX.Y.Z -m vX.Y.Z && git push origin vX.Y.Z`. Tag `main` only **after** the merge: tagging
the branch commit orphans the tag the moment a squash merge rewrites that commit. Tag promptly: until
the tag exists, every marketplace install fails, because consumers read the marketplace file from
`main` and it already names the new tag.

A ruleset blocks updating or deleting any `v*` tag, admins included: consumers pin tags, so a moved
tag would silently change what they install. A wrong tag is fixed by releasing the next version, never
by re-tagging.
