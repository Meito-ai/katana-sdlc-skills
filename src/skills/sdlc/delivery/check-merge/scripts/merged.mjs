#!/usr/bin/env node

// Read-only check that every required PR or GitLab merge request is merged into its intended base.
// Anything it cannot confirm from the live host counts as not merged. Persists and writes nothing.
//
// Prints {merged, prs: [{url, base, state, actualBase, mergedAt, ok, reason}]}.
// Exit 0: every PR is merged into its base; exit 1: at least one is not, or cannot be confirmed;
// exit 2: usage error.

import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { program } from './program.mjs';

const USAGE = 'usage: merged.mjs --pr <url> --base <branch> [--pr <url> --base <branch> ...]';
const OPTIONS = ['pr', 'base'];

function target(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  // The URL can come from an untrusted comment: accept the plain PR address and nothing around it.
  if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.search || parsed.hash) return null;
  const github = /^\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)\/?$/.exec(parsed.pathname);
  const gitlab = /^\/([\w./-]+?)\/-\/merge_requests\/(\d+)\/?$/.exec(parsed.pathname);
  const [, path, number] = github ?? gitlab ?? [];
  if (!path) return null;
  const project = `${parsed.origin}/${path}`;
  return { host: github ? 'github' : 'gitlab', project, number, key: `${project}#${number}`.toLowerCase() };
}

function read(pr, url) {
  const [command, args] = pr.host === 'github'
    ? ['gh', ['pr', 'view', url, '--json', 'url,state,baseRefName,mergedAt']]
    : ['glab', ['mr', 'view', pr.number, '-R', pr.project, '--output', 'json']];
  let out;
  try {
    out = execFileSync(program(command), args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`${command} is not installed`);
    throw new Error(`${error.stderr ?? ''}`.trim().split('\n')[0] || `${command} exited ${error.status}`);
  }
  let data;
  try {
    data = JSON.parse(out);
  } catch {
    throw new Error(`${command} answer is not JSON`);
  }
  const live = pr.host === 'github'
    ? { url: data.url, state: data.state, base: data.baseRefName, mergedAt: data.mergedAt }
    : { url: data.web_url, state: data.state, base: data.target_branch, mergedAt: data.merged_at };
  if (!live.url || !live.state || !live.base) throw new Error(`${command} answer is missing the URL, state or base`);
  if (target(live.url)?.key !== pr.key) throw new Error(`resolved to a different PR (${live.url})`);
  const state = live.state.toLowerCase();
  return { ...live, state: state === 'opened' ? 'open' : state };
}

function check({ url, base, pr }) {
  let live;
  try {
    live = read(pr, url);
  } catch (error) {
    return { url, base, state: 'unknown', actualBase: null, mergedAt: null, ok: false, reason: error.message };
  }
  let reason = null;
  if (live.state === 'closed') reason = 'closed without merging';
  else if (live.state !== 'merged') reason = `still ${live.state}`;
  else if (live.base !== base) reason = `merged into ${live.base}, not ${base}`;
  return { url, base, state: live.state, actualBase: live.base, mergedAt: live.mergedAt ?? null, ok: reason === null, reason };
}

function required() {
  const { values } = parseArgs({
    options: Object.fromEntries(OPTIONS.map((name) => [name, { type: 'string', multiple: true }])),
  });
  const { pr: urls = [], base: bases = [] } = values;
  if (urls.length === 0 || urls.length !== bases.length || bases.some((base) => !base.trim())) throw new Error(USAGE);
  const prs = urls.map((url, index) => ({ url, base: bases[index], pr: target(url) }));
  const bad = prs.find(({ pr }) => !pr);
  if (bad) throw new Error(`${bad.url} is not a GitHub PR or GitLab merge request URL`);
  if (new Set(prs.map(({ pr }) => pr.key)).size !== prs.length) throw new Error('the same PR is listed twice');
  return prs;
}

try {
  const prs = required().map(check);
  const merged = prs.every(({ ok }) => ok);
  console.log(JSON.stringify({ merged, prs }, null, 2));
  process.exitCode = merged ? 0 : 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
