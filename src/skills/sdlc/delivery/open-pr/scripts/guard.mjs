#!/usr/bin/env node

// Minimal stateless guard run before modifying an existing PR or GitLab merge request.
// Confirms the PR belongs to origin's repo, is still open on the checked-out branch,
// matches the expected remote head on origin and the PR, and local HEAD builds on it.
// Performs no polling, manages no deadlines, and writes nothing.
//
// Exit 0 prints {host, url, branch, head, draft}; exit 1 prints `refresh withheld: <reason>`;
// exit 2 is a usage error.

import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import process from 'node:process';
import { parseArgs } from 'node:util';

const USAGE = 'usage: guard.mjs --pr <url> --expected-head <full sha> [--checkout <dir>]';
const OPTIONS = ['pr', 'expected-head', 'checkout'];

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

const clean = (path) => path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '').toLowerCase();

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

function sameProject(origin, at) {
  if (!origin || origin.path !== at.path) return false;
  return origin.web ? origin.host.toLowerCase() === at.host.toLowerCase() : origin.hostname.toLowerCase() === at.hostname.toLowerCase();
}

function readPr(pr, url, cwd) {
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
    ? { state: data.state, branch: data.headRefName, head: data.headRefOid, draft: data.isDraft, webUrl: data.url }
    : { state: data.state === 'opened' ? 'open' : data.state, branch: data.source_branch, head: data.sha, draft: data.draft, webUrl: data.web_url };
  if (fields.webUrl) {
    const resolved = target(fields.webUrl);
    if (!resolved || resolved.host !== pr.host || resolved.number !== pr.number || !sameProject(resolved.at, pr.at)) {
      withhold(`${url} resolved to a different PR/MR (${fields.webUrl})`);
    }
  }
  if (!fields.state || !fields.branch || !fields.head || typeof fields.draft !== 'boolean') {
    withhold(`cannot read ${url}: state, branch, head or review status missing`);
  }
  return { ...fields, state: fields.state.toLowerCase(), head: fields.head.toLowerCase() };
}

function check({ pr: url, 'expected-head': expected, checkout: cwd = process.cwd() }) {
  if (!statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) withhold(`checkout ${cwd} is not a directory`);
  const pr = target(url);
  if (!pr) withhold(`${url} is not a GitHub PR or GitLab merge request URL`);
  const origin = run('git', ['remote', 'get-url', 'origin'], cwd);
  if (!origin.ok) withhold(`cannot read origin: ${origin.why}`);
  if (!sameProject(project(origin.out), pr.at)) withhold(`${url} is not a PR of origin ${origin.out}`);

  const branch = run('git', ['symbolic-ref', '--short', 'HEAD'], cwd);
  if (!branch.ok) withhold(`cannot read the checked-out branch: ${branch.why}`);

  const live = readPr(pr, url, cwd);
  if (live.state !== 'open') withhold(`${url} is ${live.state}`);
  if (live.branch !== branch.out) withhold(`${url} is the PR of ${live.branch}, not of ${branch.out}`);

  const push = run('git', ['remote', 'get-url', '--push', 'origin'], cwd);
  if (!push.ok) withhold(`cannot read origin: ${push.why}`);
  const tip = run('git', ['ls-remote', '--', push.out, `refs/heads/${live.branch}`], cwd);
  if (!tip.ok) withhold(`cannot read origin ${live.branch}: ${tip.why}`);
  const remote = tip.out.split(/\s+/)[0]?.toLowerCase();
  if (!remote) withhold(`branch ${live.branch} is gone from origin`);
  if (remote !== expected) withhold(`origin ${live.branch} is at ${remote}, expected ${expected}`);
  if (live.head !== expected) withhold(`${url} is at ${live.head}, expected ${expected}`);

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
