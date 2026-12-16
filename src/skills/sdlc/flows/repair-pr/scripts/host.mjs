// Code host plumbing shared by select.mjs, snapshot.mjs and monitor.mjs: git calls, PR URL and remote parsing, read-only CLI
// calls through `gh` and `glab`, and what to tell a person when a host cannot be read.

import { execFileSync, spawnSync } from 'node:child_process';

/** Runs one git command in `cwd` and returns its trimmed output, or null when it fails. */
export function git(cwd, args) {
  try {
    return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

/** The PR or merge request a URL names, or null when it names neither. */
export function parsePrUrl(text) {
  let url;
  try {
    url = new URL(String(text).trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const path = url.pathname.replace(/\/+$/, '');
  // A URL copied from a tab of the PR (files, commits, checks, diffs, pipelines) names the same PR.
  const gitlab = /^\/(.+?)\/-\/merge_requests\/(\d+)(?:\/[a-z_]+)?$/.exec(path);
  if (gitlab) {
    return { host: 'gitlab', hostname: url.host, repo: gitlab[1], number: Number(gitlab[2]), url: `https://${url.host}/${gitlab[1]}/-/merge_requests/${gitlab[2]}` };
  }
  const github = /^\/([^/]+\/[^/]+)\/pull\/(\d+)(?:\/[a-z]+)?$/.exec(path);
  if (github) {
    return { host: 'github', hostname: url.host, repo: github[1], number: Number(github[2]), url: `https://${url.host}/${github[1]}/pull/${github[2]}` };
  }
  return null;
}

/** The host, hostname and repository path of a git remote URL (https, ssh or scp-like), or null. */
export function parseRemote(remote) {
  const text = String(remote ?? '').trim();
  let hostname;
  let path;
  const scp = /^(?:[^@/]+@)?([^:/]+):(?!\/)(.+)$/.exec(text);
  if (/^[a-z+]+:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      hostname = url.host.replace(/:22$/, '');
      path = url.pathname;
    } catch {
      return null;
    }
  } else if (scp) {
    [, hostname, path] = scp;
  } else {
    return null;
  }
  const repo = path.replace(/^\/+/, '').replace(/\.git$/, '').replace(/\/+$/, '');
  if (!repo.includes('/')) return null;
  const host = /gitlab/i.test(hostname) ? 'gitlab' : /github/i.test(hostname) ? 'github' : null;
  return { host, hostname, repo };
}

/** The canonical URL of PR `number` in `repo` on `hostname`. */
export function prUrl(host, hostname, repo, number) {
  return host === 'gitlab'
    ? `https://${hostname}/${repo}/-/merge_requests/${number}`
    : `https://${hostname}/${repo}/pull/${number}`;
}

/** Runs one read-only CLI call. `missing` is true when the tool is not installed. */
export function run(tool, args, { cwd } = {}) {
  const result = spawnSync(tool, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) {
    return { ok: false, missing: result.error.code === 'ENOENT', stdout: '', stderr: result.error.message, code: null };
  }
  return { ok: result.status === 0, missing: false, stdout: result.stdout ?? '', stderr: result.stderr ?? '', code: result.status };
}

/** Why a CLI call failed, from its stderr: not-found, forbidden, auth, network or other. */
export function failureKind(result) {
  if (result.missing) return 'missing';
  const text = `${result.stderr}\n${result.stdout}`;
  if (/HTTP 404|404 Not Found|\bnot found\b|could not resolve to a/i.test(text)) return 'not-found';
  if (/HTTP 401|401 Unauthorized|auth login|not logged|authenticat|token/i.test(text)) return 'auth';
  if (/HTTP 403|403 Forbidden|forbidden|permission|access denied/i.test(text)) return 'forbidden';
  if (/could not connect|connection refused|timed? ?out|no such host|network|ENOTFOUND|EAI_AGAIN|dial tcp/i.test(text)) return 'network';
  return 'other';
}

/** The CLI that reads `host`. */
export const cliOf = (host) => (host === 'gitlab' ? 'glab' : 'gh');

/** The hostname flag `gh api` and `glab api` need for a host other than the public one. */
export function hostnameArgs(host, hostname) {
  const publicHost = host === 'gitlab' ? 'gitlab.com' : 'github.com';
  return hostname && hostname !== publicHost ? ['--hostname', hostname] : [];
}

/** The access a failed read needs and how to restore it. */
export function accessHelp(host, hostname, result) {
  const tool = cliOf(host);
  const login = `${tool} auth login${hostnameArgs(host, hostname).length > 0 ? ` --hostname ${hostname}` : ''}`;
  switch (failureKind(result)) {
    case 'missing':
      return { need: `the ${tool} CLI`, restore: `install ${tool}, then run ${login}` };
    case 'auth':
      return { need: `a signed-in ${tool} session for ${hostname}`, restore: `run ${login}` };
    case 'forbidden':
      return { need: `read access to the repository on ${hostname}`, restore: `ask a maintainer for read access, or run ${login} as an account that has it` };
    case 'network':
      return { need: `a connection to ${hostname}`, restore: `check the network or VPN connection to ${hostname}` };
    default:
      return { need: `a working ${tool} call to ${hostname}`, restore: `run ${tool} auth status and fix what it reports` };
  }
}

/** The first line of a CLI failure, for a report. */
export function firstLine(result) {
  return (`${result.stderr}`.trim() || `${result.stdout}`.trim() || `exit ${result.code}`).split(/\r?\n/)[0];
}

/** The command that retries a repair run for `target`. */
export const retryCommand = (target) => (target ? `/repair-pr ${target}` : '/repair-pr');
