#!/usr/bin/env node

// Find the one PR or merge request a repair run is for: from its URL, from its number in the repository
// of the current checkout, or from the current branch. Reads the code host through `gh` or `glab` and
// changes nothing. Prints one JSON object whose `status` is selected, ambiguous, not-found, missing or
// unavailable; every status but selected carries what to do next and the exact command to retry.

import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { accessHelp, failureKind, firstLine, hostnameArgs, parsePrUrl, parseRemote, prUrl, retryCommand, run } from './host.mjs';

const USAGE = `usage:
  select.mjs resolve [--target <url|number>] [--cwd <dir>]`;

const GH_FIELDS = 'number,url,title,state,headRefName,headRefOid,baseRefName';

function git(cwd, args) {
  try {
    return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

const GL_STATES = { opened: 'open', merged: 'merged', closed: 'closed', locked: 'closed' };

function fromGitHub(pr) {
  return {
    number: pr.number,
    url: pr.url,
    title: pr.title ?? '',
    state: String(pr.state ?? '').toLowerCase(),
    headRef: pr.headRefName ?? null,
    expectedHead: pr.headRefOid ?? null,
    base: pr.baseRefName ?? null,
  };
}

function fromGitLab(mr) {
  return {
    number: mr.iid,
    url: mr.web_url,
    title: mr.title ?? '',
    state: GL_STATES[mr.state] ?? String(mr.state ?? ''),
    headRef: mr.source_branch ?? null,
    expectedHead: mr.sha ?? null,
    base: mr.target_branch ?? null,
  };
}

function unavailable(target, host, hostname, result) {
  return { status: 'unavailable', host, hostname, ...accessHelp(host, hostname, result), detail: firstLine(result), retry: retryCommand(target) };
}

/** Reads one PR by its parsed URL. */
function readOne(parsed, { cwd }) {
  const { host, hostname, repo, number } = parsed;
  const result = host === 'gitlab'
    ? run('glab', ['api', ...hostnameArgs(host, hostname), `projects/${encodeURIComponent(repo)}/merge_requests/${number}`], { cwd })
    : run('gh', ['pr', 'view', parsed.url, '--json', GH_FIELDS], { cwd });
  if (!result.ok) {
    if (failureKind(result) === 'not-found') {
      return { status: 'not-found', reason: `${parsed.url} does not exist or is not visible`, need: 'the URL of an existing PR', restore: 'check the URL and pass it again', retry: retryCommand('<PR URL>') };
    }
    return unavailable(parsed.url, host, hostname, result);
  }
  const pr = host === 'gitlab' ? fromGitLab(JSON.parse(result.stdout)) : fromGitHub(JSON.parse(result.stdout));
  return { status: 'selected', host, hostname, repo, ...pr, url: pr.url || parsed.url, retry: retryCommand(pr.url || parsed.url) };
}

/** The open PRs whose source branch is `branch` in the origin repository. */
function listForBranch(origin, branch, { cwd }) {
  const { host, hostname, repo } = origin;
  const result = host === 'gitlab'
    ? run('glab', ['api', ...hostnameArgs(host, hostname), `projects/${encodeURIComponent(repo)}/merge_requests?state=opened&source_branch=${encodeURIComponent(branch)}`], { cwd })
    : run('gh', ['pr', 'list', '--repo', `${hostname}/${repo}`, '--head', branch, '--state', 'open', '--json', GH_FIELDS], { cwd });
  if (!result.ok) return { result };
  const items = JSON.parse(result.stdout || '[]');
  return { prs: items.map(host === 'gitlab' ? fromGitLab : fromGitHub) };
}

/** The origin remote's host; a hostname naming neither host is the one whose CLI is signed in to it. */
function originOf(cwd) {
  const remote = git(cwd, ['remote', 'get-url', 'origin']);
  const origin = remote ? parseRemote(remote) : null;
  if (!origin || origin.host) return origin;
  if (run('gh', ['auth', 'status', '--hostname', origin.hostname], { cwd }).ok) return { ...origin, host: 'github' };
  if (run('glab', ['auth', 'status', '--hostname', origin.hostname], { cwd }).ok) return { ...origin, host: 'gitlab' };
  return origin;
}

/** The PR a repair run is for, as `select.mjs resolve` prints it. */
export function resolve({ target = '', cwd = process.cwd() } = {}) {
  const text = String(target ?? '').trim();

  if (text && !/^#?\d+$/.test(text)) {
    const parsed = parsePrUrl(text);
    if (!parsed) {
      return { status: 'missing', reason: `${text} is neither a PR URL nor a number`, need: 'a PR or merge request URL, or its number inside the repository checkout', restore: 'pass the URL the code host shows for the PR', retry: retryCommand('<PR URL>') };
    }
    return readOne(parsed, { cwd });
  }

  const origin = originOf(cwd);
  if (!origin || !origin.host) {
    return {
      status: 'missing',
      reason: origin ? `origin (${origin.hostname}) is on neither GitHub nor GitLab, or neither gh nor glab is signed in to it` : 'this directory has no origin remote',
      need: 'the PR URL',
      restore: 'pass the full URL of the PR',
      retry: retryCommand('<PR URL>'),
    };
  }

  if (text) {
    const number = Number(text.replace(/^#/, ''));
    return readOne({ ...origin, number, url: prUrl(origin.host, origin.hostname, origin.repo, number) }, { cwd });
  }

  const branch = git(cwd, ['branch', '--show-current']);
  if (!branch) {
    return { status: 'missing', reason: 'the checkout is on no branch', need: 'the PR URL or number', restore: 'pass the URL or number of the PR', retry: retryCommand('<PR URL>') };
  }
  const listed = listForBranch(origin, branch, { cwd });
  if (listed.result) return unavailable('', origin.host, origin.hostname, listed.result);
  if (listed.prs.length === 0) {
    return { status: 'not-found', reason: `no open PR has ${branch} as its source branch in ${origin.repo}`, need: 'the PR URL or number', restore: 'pass the URL or number of the PR', retry: retryCommand('<PR URL>') };
  }
  if (listed.prs.length > 1) {
    return {
      status: 'ambiguous',
      reason: `${listed.prs.length} open PRs have ${branch} as their source branch in ${origin.repo}`,
      candidates: listed.prs.map((pr) => ({ ...pr, command: retryCommand(pr.url) })),
    };
  }
  const [pr] = listed.prs;
  return { status: 'selected', host: origin.host, hostname: origin.hostname, repo: origin.repo, ...pr, retry: retryCommand(pr.url) };
}

function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: { target: { type: 'string' }, cwd: { type: 'string' } },
  });
  const [command] = positionals;
  if (command !== 'resolve') throw new Error(USAGE);
  console.log(JSON.stringify(resolve({ target: options.target, cwd: options.cwd ?? process.cwd() }), null, 2));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
