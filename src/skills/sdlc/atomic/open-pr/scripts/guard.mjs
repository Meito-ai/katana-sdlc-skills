#!/usr/bin/env node

// The check open-pr runs immediately before each write to a PR it refreshes: the push, the description
// edit and the visual-pr block. It confirms the target (a PR or merge request of origin's repository,
// still open, still the PR of this branch), the expected remote head (on the PR and on origin's branch,
// with local HEAD building on it) and the remaining time. Anything it cannot confirm withholds the
// write, so a refresh never replaces the PR or recreates a deleted branch. It writes nothing.
//
// Exit 0 prints {host, url, branch, head, draft}; exit 1 prints `refresh withheld: <reason>`;
// exit 2 is a usage error.

import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { parseArgs } from 'node:util';

const USAGE = 'usage: guard.mjs --pr <url> --expected-head <full sha> [--deadline <ISO-8601 time>] [--checkout <dir>]';
const OPTIONS = ['pr', 'expected-head', 'deadline', 'checkout'];

class Withheld extends Error {}
const withhold = (reason) => {
  throw new Withheld(reason);
};

function run(command, args, cwd) {
  try {
    return { ok: true, out: execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() };
  } catch (error) {
    if (error.code === 'ENOENT') return { ok: false, why: `${command} is not installed` };
    const why = `${error.stderr ?? ''}`.trim().split('\n')[0] || `${command} exited ${error.status}`;
    return { ok: false, why };
  }
}

/** `<host>/<path>` of a remote URL in https, ssh or scp form, without `.git`. */
function project(url) {
  const scp = /^[^@/]+@([^:/]+):(.+)$/.exec(url);
  let host;
  let path;
  if (scp && !url.includes('://')) [, host, path] = scp;
  else {
    try {
      const parsed = new URL(url);
      host = parsed.hostname;
      path = parsed.pathname;
    } catch {
      return null;
    }
  }
  return `${host}/${path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '')}`.toLowerCase();
}

/** The PR's host kind, its project and its number, from its URL. */
function target(url) {
  const github = /^https?:\/\/([^/]+)\/(.+?)\/pull\/(\d+)\/?$/.exec(url);
  if (github) return { host: 'github', project: `${github[1]}/${github[2]}`.toLowerCase(), number: github[3] };
  const gitlab = /^https?:\/\/([^/]+)\/(.+?)\/-\/merge_requests\/(\d+)\/?$/.exec(url);
  if (gitlab) return { host: 'gitlab', project: `${gitlab[1]}/${gitlab[2]}`.toLowerCase(), number: gitlab[3] };
  return null;
}

/** The PR as the code host has it now: state, branch, head and review status. */
function read(pr, url, cwd) {
  const res = pr.host === 'github'
    ? run('gh', ['pr', 'view', url, '--json', 'url,state,headRefName,headRefOid,isDraft'], cwd)
    : run('glab', ['mr', 'view', pr.number, '--output', 'json'], cwd);
  if (!res.ok) withhold(`cannot read ${url}: ${res.why}`);
  let data;
  try {
    data = JSON.parse(res.out);
  } catch {
    withhold(`cannot read ${url}: not JSON`);
  }
  const fields = pr.host === 'github'
    ? { state: data.state, branch: data.headRefName, head: data.headRefOid, draft: data.isDraft }
    : { state: data.state === 'opened' ? 'open' : data.state, branch: data.source_branch, head: data.sha, draft: data.draft };
  if (!fields.state || !fields.branch || !fields.head || typeof fields.draft !== 'boolean') {
    withhold(`cannot read ${url}: state, branch, head or review status missing`);
  }
  return { ...fields, state: fields.state.toLowerCase(), head: fields.head.toLowerCase() };
}

function check({ pr: url, 'expected-head': expected, deadline, checkout: cwd = process.cwd() }) {
  if (deadline !== undefined) {
    const at = Date.parse(deadline);
    if (Number.isNaN(at)) withhold(`deadline ${deadline} is not a time`);
    if (Date.now() >= at) withhold(`deadline ${deadline} has passed`);
  }

  const pr = target(url);
  if (!pr) withhold(`${url} is not a GitHub PR or GitLab merge request URL`);
  const origin = run('git', ['remote', 'get-url', 'origin'], cwd);
  if (!origin.ok) withhold(`cannot read origin: ${origin.why}`);
  if (project(origin.out) !== pr.project) withhold(`${url} is not a PR of origin ${origin.out}`);

  const live = read(pr, url, cwd);
  if (live.state !== 'open') withhold(`${url} is ${live.state}`);
  const branch = run('git', ['symbolic-ref', '--short', 'HEAD'], cwd);
  if (!branch.ok) withhold(`cannot read the checked-out branch: ${branch.why}`);
  if (live.branch !== branch.out) withhold(`${url} is the PR of ${live.branch}, not of ${branch.out}`);
  if (live.head !== expected) withhold(`${url} is at ${live.head}, expected ${expected}`);

  const push = run('git', ['remote', 'get-url', '--push', 'origin'], cwd);
  if (!push.ok) withhold(`cannot read origin: ${push.why}`);
  const tip = run('git', ['ls-remote', push.out, `refs/heads/${live.branch}`], cwd);
  if (!tip.ok) withhold(`cannot read origin ${live.branch}: ${tip.why}`);
  const remote = tip.out.split(/\s+/)[0]?.toLowerCase();
  if (!remote) withhold(`branch ${live.branch} is gone from origin`);
  if (remote !== expected) withhold(`origin ${live.branch} is at ${remote}, expected ${expected}`);

  const head = run('git', ['rev-parse', 'HEAD'], cwd);
  if (!head.ok) withhold(`cannot read HEAD: ${head.why}`);
  if (!run('git', ['merge-base', '--is-ancestor', expected, 'HEAD'], cwd).ok) {
    withhold(`HEAD ${head.out} does not build on ${expected}`);
  }
  return { host: pr.host, url, branch: live.branch, head: live.head, draft: live.draft };
}

try {
  const { values: options } = parseArgs({
    options: Object.fromEntries(OPTIONS.map((name) => [name, { type: 'string' }])),
  });
  if (!options.pr || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(options['expected-head'] ?? '')) {
    console.error(USAGE);
    process.exitCode = 2;
  } else {
    console.log(JSON.stringify(check(options)));
  }
} catch (error) {
  if (error instanceof Withheld) {
    console.error(`refresh withheld: ${error.message}`);
    process.exitCode = 1;
  } else {
    console.error(error.message);
    process.exitCode = 2;
  }
}
