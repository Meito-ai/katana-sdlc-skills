#!/usr/bin/env node

// Judges whether a branch's work survives on the default branch, before branch-shutdown deletes it.
// `check` never changes a branch or a file. A verdict that allows deletion always rests on something
// found: a check that fails, or answers nothing, stops with an error and allows no deletion.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, rmdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

import { Stop, git, layout, lines, main, nulls, program, worktrees } from './worktree.mjs';

const USAGE = `Usage:
  gate.mjs check <branch>... [--default <branch>]
  gate.mjs clear-state <branch>

  check         Fetch, then print one verdict per branch as JSON; the exit status is 0 only when
                every branch may be deleted
  clear-state   Delete katana's run state of a deleted branch from a plain clone's git folder`;

const PASSING = ['MERGED', 'SQUASHED'];

const commitOf = (ref) => git('.', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { allow: [1] }).out.trim() || null;

/** Whether `a` is in the history of `b`; git exits 0 or 1 for an answer, anything else for a failure. */
const isAncestor = (a, b) => git('.', ['merge-base', '--is-ancestor', a, b], { allow: [1] }).status === 0;

const oneline = (range) => lines(git('.', ['log', '--oneline', '--no-decorate', range]).out);

/** The branch's pull requests, or why they could not be read. */
function pullRequests(branch) {
  const fields = 'number,state,url,baseRefName,headRefOid,mergeCommit';
  const result = spawnSync(program('gh'), ['pr', 'list', '--head', branch, '--state', 'all', '--limit', '100', '--json', fields], { encoding: 'utf8', timeout: 60000 });
  if (result.error || result.status !== 0) return { prs: [], prState: `unavailable: ${result.error?.message ?? result.stderr.trim()}` };
  try {
    return { prs: JSON.parse(result.stdout), prState: 'read' };
  } catch {
    return { prs: [], prState: 'unavailable: gh did not answer with JSON' };
  }
}

/** The files the branch changed, and those of them whose content on the default branch is different. */
function compare(tip, target) {
  const base = git('.', ['merge-base', target, tip], { allow: [1] }).out.trim();
  if (!base) throw new Stop(`${tip} and ${target} share no history (a shallow clone hides it: \`git fetch --unshallow\`). No verdict.`);
  const names = (from, to) => nulls(git('.', ['diff-tree', '-r', '-z', '--name-only', '--no-renames', from, to]).out);
  const different = new Set(names(target, tip));
  const changed = names(base, tip);
  return { changed, lost: changed.filter((path) => different.has(path)) };
}

function judge(branch, defaultBranch, target, heads, branches) {
  if (branch === defaultBranch) throw new Stop(`${branch} is the default branch. Nothing is judged.`);
  const local = branches.get(branch) ?? null;
  const remote = heads.get(branch) ?? null;
  if (remote && !commitOf(remote)) throw new Stop(`origin has ${branch} at ${remote}, which the fetch did not bring. Widen \`git config remote.origin.fetch\` to "+refs/heads/*:refs/remotes/origin/*", or run this again if somebody just pushed. No verdict.`);
  const worktree = worktrees('.').find((entry) => entry.branch === branch)?.path ?? null;
  const facts = { branch, local, remote, worktree };
  if (!local && !remote) return { ...facts, verdict: 'GONE', evidence: 'No local or remote branch has this name. Check the spelling, or it is already deleted.' };

  if (local && remote && !isAncestor(local, remote)) {
    return { ...facts, verdict: 'DIVERGED', evidence: 'The local branch has commits its remote does not.', localOnly: oneline(`${remote}..${local}`), remoteOnly: oneline(`${local}..${remote}`) };
  }
  // The remote tip contains the local one here, so judging it covers both.
  const tip = remote ?? local;
  const { prs, prState } = pullRequests(branch);
  const seen = { ...facts, tip, prState, prs: prs.map(({ number, state, url }) => ({ number, state, url })) };

  const open = prs.find((pr) => pr.state === 'OPEN');
  if (open) return { ...seen, verdict: 'OPEN', evidence: `PR #${open.number} is open.` };
  if (isAncestor(tip, target)) return { ...seen, verdict: 'MERGED', evidence: `${tip} is in the history of origin/${defaultBranch}.` };
  const merged = prs.find((pr) => pr.state === 'MERGED' && pr.headRefOid === tip && pr.baseRefName === defaultBranch && pr.mergeCommit && commitOf(pr.mergeCommit.oid) && isAncestor(pr.mergeCommit.oid, target));
  if (merged) return { ...seen, verdict: 'MERGED', evidence: `PR #${merged.number} merged exactly this tip as ${merged.mergeCommit.oid}, which is on origin/${defaultBranch}.` };

  const { changed, lost } = compare(tip, target);
  if (changed.length > 0 && lost.length === 0) {
    return { ...seen, verdict: 'SQUASHED', evidence: `All ${changed.length} files the branch changed are identical on origin/${defaultBranch}.` };
  }
  return {
    ...seen,
    verdict: 'ORPHANS',
    evidence: changed.length === 0 ? 'The commits change nothing overall, so no file can show that they survived.' : `${lost.length} of ${changed.length} changed files differ on origin/${defaultBranch}.`,
    commits: oneline(`${target}..${tip}`),
    files: lost,
  };
}

function check(branches, options) {
  git('.', ['fetch', 'origin', '--prune'], { show: true });
  const head = git('.', ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], { allow: [1] }).out.trim();
  const defaultBranch = options.default ?? head.replace(/^origin\//, '');
  if (!defaultBranch) throw new Stop('refs/remotes/origin/HEAD is not set. Run `git remote set-head origin --auto`, or name the default branch with --default <branch>.');
  const target = commitOf(`refs/remotes/origin/${defaultBranch}`);
  if (!target) throw new Stop(`origin/${defaultBranch} was not fetched, so nothing can be compared with it. Check the name and \`git config remote.origin.fetch\`. No verdict.`);
  // Asked directly, since a clone of a single branch has no tracking ref for the others.
  const byName = (text) => new Map(lines(text).map((line) => line.split('\trefs/heads/').reverse()));
  const listing = git('.', ['ls-remote', '--symref', 'origin', 'HEAD', 'refs/heads/*']).out;
  const heads = byName(listing);
  const current = listing.match(/^ref: refs\/heads\/(.+)\tHEAD\r?$/m)?.[1];
  if (!options.default && current && current !== defaultBranch) throw new Stop(`The remote's default branch is now ${current}, not ${defaultBranch}. Run \`git remote set-head origin --auto\`, then run this again. No verdict.`);
  if (heads.get(defaultBranch) !== target) throw new Stop(`origin/${defaultBranch} is at ${target} here and at ${heads.get(defaultBranch) ?? 'no commit'} on the remote. Widen \`git config remote.origin.fetch\` to "+refs/heads/*:refs/remotes/origin/*", or run this again if somebody just pushed. No verdict.`);
  // Listed, not looked up: on a disk that ignores letter case, git finds a branch under a name it does not have.
  const local = byName(git('.', ['for-each-ref', '--format=%(objectname)%09%(refname)', 'refs/heads/']).out);
  const verdicts = branches.map((branch) => judge(branch, defaultBranch, target, heads, local));
  if (!verdicts.every(({ verdict }) => PASSING.includes(verdict))) process.exitCode = 2;
  return JSON.stringify({ defaultBranch, verdicts }, null, 2);
}

function clearState(branch) {
  if (layout('.').bare) return 'A bare-clone worktree takes its run state with it. Nothing to clear.';
  git('.', ['check-ref-format', '--branch', branch]);
  if (commitOf(`refs/heads/${branch}`)) throw new Stop(`${branch} still exists. Delete the branch first; nothing was cleared.`);
  if (git('.', ['for-each-ref', '--count=1', `refs/heads/${branch}/`]).out) throw new Stop(`Branches below ${branch}/ exist and keep their run state in the same folder. Nothing was cleared.`);
  const gitDir = git('.', ['rev-parse', '--path-format=absolute', '--git-dir']).out.trim();
  const state = join(gitDir, 'katana', branch);
  if (!existsSync(state)) return `No run state for ${branch}.`;
  rmSync(state, { recursive: true, maxRetries: 5, retryDelay: 200 });
  for (let dir = dirname(state); dir !== dirname(join(gitDir, 'katana')) && readdirSync(dir).length === 0; dir = dirname(dir)) rmdirSync(dir);
  return `Cleared ${state}.`;
}

main(import.meta.url, (args) => {
  const { values: options, positionals } = parseArgs({ args, allowPositionals: true, options: { default: { type: 'string' } } });
  const [command, ...branches] = positionals;
  if (branches.length === 0) throw new Stop(USAGE);
  if (command === 'check') return check(branches, options);
  if (command === 'clear-state' && branches.length === 1) return clearState(branches[0]);
  throw new Stop(USAGE);
});
