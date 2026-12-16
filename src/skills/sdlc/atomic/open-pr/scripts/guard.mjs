#!/usr/bin/env node

// The check open-pr runs immediately before each write to a PR it refreshes: the push, the description
// edit and the visual-pr block. It confirms the target (a PR or merge request of origin's repository,
// still open, still the PR of this branch), the expected remote head (on the PR and on origin's branch,
// with local HEAD building on it) and the remaining time. Anything it cannot confirm withholds the
// write, so a refresh never replaces the PR or recreates a deleted branch. It writes nothing.
//
// Right after a push the code host can still report the PR's previous head for a moment. When origin's
// branch already holds the expected head, the PR is read again for up to `--settle` seconds (default
// 10) before its head counts as unexpected.
//
// Exit 0 prints {host, url, branch, head, draft}; exit 1 prints `refresh withheld: <reason>`;
// exit 2 is a usage error.

import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import process from 'node:process';
import { parseArgs } from 'node:util';

const USAGE = 'usage: guard.mjs --pr <url> --expected-head <full sha> [--deadline <ISO-8601 time>] [--settle <seconds>] [--checkout <dir>]';
const OPTIONS = ['pr', 'expected-head', 'deadline', 'settle', 'checkout'];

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

/**
 * Where a remote URL points: its host with any port, its host name alone, its project path without
 * `.git`, and whether it is a web (http or https) URL, whose port is also the web port.
 */
function project(url) {
  const scp = /^[^@/]+@([^:/]+):(.+)$/.exec(url);
  if (scp && !url.includes('://')) return { host: scp[1], hostname: scp[1], path: clean(scp[2]), web: false };
  try {
    const parsed = new URL(url);
    return { host: parsed.host, hostname: parsed.hostname, path: clean(parsed.pathname), web: /^https?:$/.test(parsed.protocol) };
  } catch {
    return null;
  }
}
const clean = (path) => path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '').toLowerCase();

/** The PR's host kind, where it lives and its number, from its URL. */
function target(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(parsed.protocol)) return null;
  const github = /^\/(.+?)\/pull\/(\d+)\/?$/.exec(parsed.pathname);
  const gitlab = /^\/(.+?)\/-\/merge_requests\/(\d+)\/?$/.exec(parsed.pathname);
  const [, path, number] = github ?? gitlab ?? [];
  if (!path) return null;
  return { host: github ? 'github' : 'gitlab', at: { host: parsed.host, hostname: parsed.hostname, path: clean(path) }, number };
}

/** True when the PR lives in origin's project: same path, and same host (with its port, for a web origin). */
function sameProject(origin, at) {
  if (!origin || origin.path !== at.path) return false;
  return origin.web ? origin.host.toLowerCase() === at.host.toLowerCase() : origin.hostname.toLowerCase() === at.hostname.toLowerCase();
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

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function check({ pr: url, 'expected-head': expected, deadline, settle = '10', checkout: cwd = process.cwd() }) {
  let until = Infinity;
  if (deadline !== undefined) {
    until = Date.parse(deadline);
    if (Number.isNaN(until)) withhold(`deadline ${deadline} is not a time`);
    if (Date.now() >= until) withhold(`deadline ${deadline} has passed`);
  }

  if (!statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) withhold(`checkout ${cwd} is not a directory`);
  const pr = target(url);
  if (!pr) withhold(`${url} is not a GitHub PR or GitLab merge request URL`);
  const origin = run('git', ['remote', 'get-url', 'origin'], cwd);
  if (!origin.ok) withhold(`cannot read origin: ${origin.why}`);
  if (!sameProject(project(origin.out), pr.at)) withhold(`${url} is not a PR of origin ${origin.out}`);

  const branch = run('git', ['symbolic-ref', '--short', 'HEAD'], cwd);
  if (!branch.ok) withhold(`cannot read the checked-out branch: ${branch.why}`);
  const confirm = (live) => {
    if (live.state !== 'open') withhold(`${url} is ${live.state}`);
    if (live.branch !== branch.out) withhold(`${url} is the PR of ${live.branch}, not of ${branch.out}`);
    return live;
  };
  let live = confirm(read(pr, url, cwd));

  const push = run('git', ['remote', 'get-url', '--push', 'origin'], cwd);
  if (!push.ok) withhold(`cannot read origin: ${push.why}`);
  const tip = run('git', ['ls-remote', push.out, `refs/heads/${live.branch}`], cwd);
  if (!tip.ok) withhold(`cannot read origin ${live.branch}: ${tip.why}`);
  const remote = tip.out.split(/\s+/)[0]?.toLowerCase();
  if (!remote) withhold(`branch ${live.branch} is gone from origin`);
  if (remote !== expected) withhold(`origin ${live.branch} is at ${remote}, expected ${expected}`);

  // origin holds the expected head: a PR still at another one may be the host catching up.
  const seconds = Number(settle);
  if (!Number.isFinite(seconds) || seconds < 0) withhold(`settle ${settle} is not a number of seconds`);
  const stop = Math.min(Date.now() + seconds * 1000, until);
  while (live.head !== expected && Date.now() < stop) {
    sleep(Math.min(1000, stop - Date.now()));
    live = confirm(read(pr, url, cwd));
  }
  if (live.head !== expected) withhold(`${url} is at ${live.head}, expected ${expected}`);

  const head = run('git', ['rev-parse', 'HEAD'], cwd);
  if (!head.ok) withhold(`cannot read HEAD: ${head.why}`);
  if (!run('git', ['merge-base', '--is-ancestor', expected, 'HEAD'], cwd).ok) {
    withhold(`HEAD ${head.out} does not build on ${expected}`);
  }
  // The wait or the reads may have run past the deadline: confirm the time left last.
  if (Date.now() >= until) withhold(`deadline ${deadline} has passed`);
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
