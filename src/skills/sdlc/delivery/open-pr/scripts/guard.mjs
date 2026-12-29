#!/usr/bin/env node

// Minimal stateless guard run before modifying an existing PR or GitLab merge request.
// Confirms origin and every actual push destination belong to the PR's repository,
// the PR is still open on the checked-out branch, every push destination and the PR
// match the expected head (with a brief read-only recheck if the PR API briefly lags
// behind an already-pushed ancestor head), and local HEAD builds on it.
// Manages no deadlines, persists no state, and writes nothing.
//
// Exit 0 prints {host, url, branch, head, draft} and the host's merge state as it names it: mergeable and
// mergeStateStatus on GitHub, has_conflicts and merge_status on GitLab. A conflict never withholds a write,
// since its fix is one. Exit 1 prints `refresh withheld: <reason>`; exit 2 is a usage error.

import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { program } from './program.mjs';

const USAGE = 'usage: guard.mjs --pr <url> --expected-head <full sha> [--checkout <dir>]';
const OPTIONS = ['pr', 'expected-head', 'checkout'];
// Brief read-only backoff solely when every push destination is already at expected-head
// while the host PR API still reports a strict ancestor of expected-head (post-push API lag).
const API_LAG_RECHECK_DELAYS_MS = [1000, 2000];

class Withheld extends Error {}
const withhold = (reason) => {
  throw new Withheld(reason);
};

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function run(command, args, cwd) {
  try {
    return { ok: true, out: execFileSync(program(command), args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() };
  } catch (error) {
    if (error.code === 'ENOENT') return { ok: false, why: `${command} is not installed` };
    const why = `${error.stderr ?? ''}`.trim().split('\n')[0] || `${command} exited ${error.status}`;
    return { ok: false, why };
  }
}

const clean = (path) => path.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '').toLowerCase();

function project(url) {
  if (/\s/.test(url) || url.includes('::')) return null;
  const scp = /^[^@:/\s-][^@:/\s]*@([^:/\s-][^:/\s]*):(.+)$/.exec(url);
  if (scp && !url.includes('://')) return { host: scp[1], hostname: scp[1], path: clean(scp[2]), web: false };
  try {
    const parsed = new URL(url);
    if (!/^(?:https?|ssh|git):$/.test(parsed.protocol)) return null;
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

function pushDestinations(branchName, cwd) {
  // Check origin (explicit `git push origin`) plus the winning default push remote in Git's
  // precedence order (`branch.<branch>.pushRemote` -> `remote.pushDefault` -> `branch.<branch>.remote`).
  const remotes = ['origin'];
  for (const key of [`branch.${branchName}.pushRemote`, 'remote.pushDefault', `branch.${branchName}.remote`]) {
    const cfg = run('git', ['config', '--get', key], cwd);
    if (cfg.ok && cfg.out) {
      if (!remotes.includes(cfg.out)) remotes.push(cfg.out);
      break;
    }
  }
  const urls = [];
  for (const remote of remotes) {
    const push = run('git', ['remote', 'get-url', '--push', '--all', '--', remote], cwd);
    if (!push.ok) withhold(`cannot read push destination for ${remote}: ${push.why}`);
    const lines = push.out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (lines.length === 0) withhold(`no push URL configured for ${remote}`);
    for (const u of lines) {
      if (!urls.includes(u)) urls.push(u);
    }
  }
  return urls;
}

// `C:\repos` is a folder on Windows; elsewhere git reads any `name:path` as a remote host.
const drive = process.platform === 'win32' ? /^[A-Za-z]:(?=[\\/])/ : '';
const isLocalDir = (dest, cwd) => !dest.replace(drive, '').includes(':') && Boolean(statSync(resolve(cwd, dest), { throwIfNoEntry: false })?.isDirectory());

function readPr(pr, url, cwd) {
  const res = pr.host === 'github'
    ? run('gh', ['pr', 'view', url, '--json', 'url,state,headRefName,headRefOid,isDraft,mergeable,mergeStateStatus'], cwd)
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
  const mergeState = pr.host === 'github'
    ? { mergeable: data.mergeable, mergeStateStatus: data.mergeStateStatus }
    : { has_conflicts: data.has_conflicts, merge_status: data.merge_status };
  if (fields.webUrl) {
    const resolved = target(fields.webUrl);
    if (!resolved || resolved.host !== pr.host || resolved.number !== pr.number || !sameProject(resolved.at, pr.at)) {
      withhold(`${url} resolved to a different PR/MR (${fields.webUrl})`);
    }
  }
  if (!fields.state || !fields.branch || !fields.head || typeof fields.draft !== 'boolean') {
    withhold(`cannot read ${url}: state, branch, head or review status missing`);
  }
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(fields.head)) {
    withhold(`cannot read ${url}: invalid head SHA ${fields.head}`);
  }
  return { ...fields, state: fields.state.toLowerCase(), head: fields.head.toLowerCase(), mergeState };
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

  // Validate every actual push destination before contacting the host CLI.
  const destinations = pushDestinations(branch.out, cwd);
  for (const dest of destinations) {
    const parsed = project(dest);
    if (parsed) {
      if (!sameProject(parsed, pr.at)) withhold(`push destination ${dest} is not a repository of ${url}`);
    } else if (!isLocalDir(dest, cwd)) {
      withhold(`push destination ${dest} is not a repository of ${url}`);
    }
  }

  // Verify local HEAD builds on expected head and every push destination holds expected head.
  const head = run('git', ['rev-parse', 'HEAD'], cwd);
  if (!head.ok) withhold(`cannot read HEAD: ${head.why}`);
  if (!run('git', ['merge-base', '--is-ancestor', expected, 'HEAD'], cwd).ok) {
    withhold(`HEAD ${head.out} does not build on ${expected}`);
  }

  for (const dest of destinations) {
    const tip = run('git', ['ls-remote', '--', dest, `refs/heads/${branch.out}`], cwd);
    if (!tip.ok) withhold(`cannot read push destination ${dest} ${branch.out}: ${tip.why}`);
    const remote = tip.out.split(/\s+/)[0]?.toLowerCase();
    if (!remote) withhold(`branch ${branch.out} is gone from ${dest}`);
    if (remote !== expected) withhold(`push destination ${dest} ${branch.out} is at ${remote}, expected ${expected}`);
  }

  let live = readPr(pr, url, cwd);
  for (const delayMs of API_LAG_RECHECK_DELAYS_MS) {
    if (live.state !== 'open' || live.branch !== branch.out || live.head === expected) break;
    // Only recheck when the PR API reports a strict ancestor of the already-pushed expected head.
    if (!run('git', ['merge-base', '--is-ancestor', live.head, expected], cwd).ok) break;
    sleepMs(delayMs);
    live = readPr(pr, url, cwd);
  }

  if (live.state !== 'open') withhold(`${url} is ${live.state}`);
  if (live.branch !== branch.out) withhold(`${url} is the PR of ${live.branch}, not of ${branch.out}`);
  if (live.head !== expected) withhold(`${url} is at ${live.head}, expected ${expected}`);

  return { host: pr.host, url, branch: live.branch, head: live.head, draft: live.draft, ...live.mergeState };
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
