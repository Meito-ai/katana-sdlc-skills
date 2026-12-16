#!/usr/bin/env node

// Observe one PR or merge request and write it as a `katana-pr-snapshot/1` snapshot, the input
// `assess-pr` reads: identity, lifecycle, base and head, checks and failing logs for the head, merge
// state and policy, approvals, and feedback with its id, author type and revision. Reads the code host
// through `gh` or `glab` with GET calls only. A part it cannot read becomes a gap in the snapshot; a PR it
// cannot read at all prints {status: unavailable | not-found, need, restore, retry} and exits 2.

import { writeFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { accessHelp, failureKind, firstLine, hostnameArgs, parsePrUrl, retryCommand, run } from './host.mjs';

const USAGE = `usage:
  snapshot.mjs collect --url <PR url> [--output <path>]`;

export const FORMAT = 'katana-pr-snapshot/1';
const LOG_LINES = 80;
const PAGE = 100;
const MAX_PAGES = 20;

const lower = (value) => String(value ?? '').toLowerCase();
const tail = (text, lines = LOG_LINES) => String(text ?? '').replace(/\s+$/, '').split(/\r?\n/).slice(-lines).join('\n');

/** The rows of a `## Work item` section a linked PR set shares, as {repo, url, branch, base, head, self}. */
export function parseWorkItem(body) {
  const text = String(body ?? '').replaceAll('\r\n', '\n');
  const section = text.split(/^## /m).find((part) => part.startsWith('Work item\n'));
  if (!section) return [];
  const rows = section.split('\n').filter((line) => line.trim().startsWith('|')).slice(2);
  return rows.map((row) => {
    const cells = row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
    const [name = '', url = '', branch = '', base = '', head = ''] = cells;
    return {
      repo: name.replace(/\s*\((?:map|this PR)\)/g, '').trim(),
      url: /^https?:\/\//.test(url) ? url : null,
      branch,
      base,
      head,
      self: /\(this PR\)/.test(name),
    };
  }).filter(({ repo }) => repo.length > 0);
}

/** Every page of a list endpoint, read through `read`; a list longer than MAX_PAGES pages also leaves a gap. */
function readPages(read, gaps, what, path) {
  const all = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const items = read(what, `${path}${path.includes('?') ? '&' : '?'}per_page=${PAGE}&page=${page}`);
    if (items === undefined) return undefined;
    all.push(...(items ?? []));
    if ((items ?? []).length < PAGE) return all;
  }
  gaps.push({ what, reason: `only the first ${MAX_PAGES * PAGE} were read` });
  return all;
}

// ---------------------------------------------------------------------------------------------------------
// GitHub
// ---------------------------------------------------------------------------------------------------------

const GH_PR_FIELDS = [
  'number', 'url', 'title', 'state', 'isDraft', 'author', 'body', 'baseRefName', 'baseRefOid', 'headRefName',
  'headRefOid', 'mergeable', 'mergeStateStatus', 'reviewDecision', 'commits', 'statusCheckRollup',
].join(',');

function githubCheck(item, head) {
  if (item.__typename === 'StatusContext' || item.context) {
    const state = { SUCCESS: 'pass', FAILURE: 'fail', ERROR: 'fail', PENDING: 'pending', EXPECTED: 'pending' }[item.state] ?? 'pending';
    return { name: item.context, state, revision: head, required: item.isRequired ?? null, url: item.targetUrl ?? null };
  }
  let state = 'pending';
  if (item.status === 'COMPLETED') {
    state = {
      SUCCESS: 'pass', FAILURE: 'fail', TIMED_OUT: 'fail', ACTION_REQUIRED: 'fail', STARTUP_FAILURE: 'fail', STALE: 'fail',
      CANCELLED: 'cancelled', SKIPPED: 'skipped', NEUTRAL: 'neutral',
    }[item.conclusion] ?? 'fail';
  }
  const name = item.workflowName && item.name !== item.workflowName ? `${item.workflowName} / ${item.name}` : item.name;
  return { name, state, revision: head, required: item.isRequired ?? null, url: item.detailsUrl ?? null };
}

const isGitHubBot = (user) => lower(user?.type) === 'bot' || /\[bot\]$/.test(String(user?.login ?? ''));

/** A snapshot from what the GitHub CLI returned. `raw.pr` is `gh pr view --json`; the rest is REST. */
export function normalizeGitHub(raw, { observedAt = new Date().toISOString() } = {}) {
  const { pr } = raw;
  const head = pr.headRefOid ?? null;
  const commits = (pr.commits ?? []).map((c) => ({
    sha: c.oid,
    subject: c.messageHeadline ?? '',
    author: c.authors?.[0]?.login ?? c.authors?.[0]?.name ?? null,
    committedAt: c.committedDate ?? null,
  }));
  const gaps = [...(raw.gaps ?? [])];

  const protection = raw.required ?? null;
  const required = protection ? new Set([...(protection.contexts ?? []), ...(protection.checks ?? []).map((c) => c.context)]) : null;
  const items = (pr.statusCheckRollup ?? []).map((item) => {
    const check = githubCheck(item, head);
    if (check.required === null && required) check.required = [item.name, item.context, check.name].some((name) => name && required.has(name));
    if (check.state === 'fail' && raw.logs?.[check.name] !== undefined) check.log = tail(raw.logs[check.name]);
    return check;
  });
  let checks;
  if (raw.checksError) {
    checks = { status: 'unavailable', reason: raw.checksError, items };
  } else if (items.length > 0) {
    checks = { status: 'reported', items };
  } else if (raw.workflows === undefined || required === null) {
    checks = { status: 'unavailable', reason: 'no check reported and the configured checks could not be read', items };
  } else if (required.size === 0 && ((raw.workflows ?? 0) === 0 || raw.prWorkflows === 0)) {
    checks = { status: 'none-configured', items };
  } else {
    checks = { status: 'awaiting', items };
  }

  const status = pr.mergeStateStatus;
  let state = 'unknown';
  if (pr.mergeable === 'UNKNOWN' || status === 'UNKNOWN') state = 'computing';
  else if (pr.mergeable === 'CONFLICTING' || status === 'DIRTY') state = 'conflict';
  else if (status === 'BEHIND') state = 'update-required';
  else if (status === 'BLOCKED') state = 'blocked';
  else if (['CLEAN', 'UNSTABLE', 'HAS_HOOKS', 'DRAFT'].includes(status)) state = 'mergeable';
  const methods = raw.repo
    ? [['merge', raw.repo.allow_merge_commit], ['squash', raw.repo.allow_squash_merge], ['rebase', raw.repo.allow_rebase_merge]].filter(([, on]) => on).map(([m]) => m)
    : null;
  const merge = {
    state,
    behindBase: typeof raw.compare?.behind_by === 'number' ? raw.compare.behind_by > 0 : null,
    approval: {
      decision: pr.reviewDecision || null,
      outstanding: pr.reviewDecision === 'REVIEW_REQUIRED' || pr.reviewDecision === 'CHANGES_REQUESTED',
    },
    methods,
    detail: `mergeable=${pr.mergeable ?? 'null'} mergeStateStatus=${status ?? 'null'}`,
  };

  const feedback = [
    ...(raw.issueComments ?? []).map((c) => ({
      id: `issue-comment-${c.id}`, kind: 'comment', author: { login: c.user?.login ?? null, type: isGitHubBot(c.user) ? 'bot' : 'human' },
      revision: null, resolved: null, outdated: null, body: c.body ?? '', url: c.html_url ?? null, createdAt: c.created_at ?? null,
    })),
    ...(raw.reviews ?? []).filter((r) => String(r.body ?? '').trim().length > 0).map((r) => ({
      id: `review-${r.id}`, kind: 'review', state: lower(r.state), author: { login: r.user?.login ?? null, type: isGitHubBot(r.user) ? 'bot' : 'human' },
      revision: r.commit_id ?? null, resolved: null, outdated: null, body: r.body ?? '', url: r.html_url ?? null, createdAt: r.submitted_at ?? null,
    })),
    ...(raw.reviewComments ?? []).map((c) => ({
      id: `review-comment-${c.id}`, kind: 'review-comment', author: { login: c.user?.login ?? null, type: isGitHubBot(c.user) ? 'bot' : 'human' },
      revision: c.commit_id ?? null, resolved: null, outdated: c.position === null && c.line === null ? true : null,
      path: c.path ?? null, line: c.line ?? c.original_line ?? null, body: c.body ?? '', url: c.html_url ?? null, createdAt: c.created_at ?? null,
    })),
  ];

  return {
    format: FORMAT,
    host: 'github',
    observedAt,
    pr: {
      url: pr.url, number: pr.number, repo: raw.repoName ?? null, title: pr.title ?? '', state: lower(pr.state) === 'open' ? 'open' : lower(pr.state),
      draft: Boolean(pr.isDraft), author: { login: pr.author?.login ?? null, type: pr.author?.is_bot ? 'bot' : 'human' }, body: pr.body ?? '',
    },
    base: { ref: pr.baseRefName ?? '', sha: pr.baseRefOid ?? null },
    head: { ref: pr.headRefName ?? '', sha: head, committedAt: commits.at(-1)?.committedAt ?? null },
    commits,
    checks,
    merge,
    feedback,
    linked: parseWorkItem(pr.body),
    gaps,
  };
}

function ghApi(parsed, path) {
  return run('gh', ['api', ...hostnameArgs('github', parsed.hostname), path]);
}

function collectGitHub(parsed) {
  const first = run('gh', ['pr', 'view', parsed.url, '--json', GH_PR_FIELDS]);
  if (!first.ok) return { failed: first };
  const pr = JSON.parse(first.stdout);
  const raw = { pr, repoName: parsed.repo, gaps: [], logs: {} };
  const read = (what, path, { optional404 = false } = {}) => {
    const result = ghApi(parsed, path);
    if (result.ok) return JSON.parse(result.stdout || 'null');
    if (optional404 && failureKind(result) === 'not-found') return null;
    raw.gaps.push({ what, reason: firstLine(result) });
    return undefined;
  };
  const repo = parsed.repo;
  if (pr.baseRefOid && pr.headRefOid) raw.compare = read('detail: base comparison', `repos/${repo}/compare/${pr.baseRefOid}...${pr.headRefOid}`);
  raw.repo = read('policy: merge methods', `repos/${repo}`);
  // The branch, unlike its protection settings, is readable with read access and names its required checks.
  const branch = read('policy: required checks', `repos/${repo}/branches/${encodeURIComponent(pr.baseRefName)}`);
  raw.required = branch === undefined ? undefined : (branch?.protection?.required_status_checks ?? { contexts: [], checks: [] });
  if ((pr.statusCheckRollup ?? []).length === 0) {
    const workflows = read('checks: workflows', `repos/${repo}/actions/workflows`);
    raw.workflows = workflows === undefined ? undefined : workflows?.total_count ?? 0;
    // Workflows exist but none may run on a PR: count the workflow files at the head that trigger on one.
    if (raw.workflows > 0 && pr.headRefOid) {
      const files = read('checks: workflow files', `repos/${repo}/contents/.github/workflows?ref=${pr.headRefOid}`, { optional404: true });
      if (files === null) raw.prWorkflows = 0;
      else if (files !== undefined) {
        let count = 0;
        for (const file of files.filter(({ name }) => /\.ya?ml$/.test(name ?? ''))) {
          const blob = read('checks: workflow files', `repos/${repo}/contents/${file.path}?ref=${pr.headRefOid}`);
          if (blob === undefined) {
            count = undefined;
            break;
          }
          if (/\bpull_request(?:_target)?\b/.test(Buffer.from(blob?.content ?? '', 'base64').toString('utf8'))) count += 1;
        }
        raw.prWorkflows = count;
      }
    }
  } else {
    raw.workflows = null;
  }
  raw.issueComments = readPages(read, raw.gaps, 'feedback: comments', `repos/${repo}/issues/${pr.number}/comments`) ?? [];
  raw.reviews = readPages(read, raw.gaps, 'feedback: reviews', `repos/${repo}/pulls/${pr.number}/reviews`) ?? [];
  raw.reviewComments = readPages(read, raw.gaps, 'feedback: review comments', `repos/${repo}/pulls/${pr.number}/comments`) ?? [];
  for (const item of pr.statusCheckRollup ?? []) {
    const check = githubCheck(item, pr.headRefOid);
    const job = /\/actions\/runs\/\d+\/job\/(\d+)/.exec(String(item.detailsUrl ?? ''));
    if (check.state !== 'fail' || !job) continue;
    const log = ghApi(parsed, `repos/${repo}/actions/jobs/${job[1]}/logs`);
    if (log.ok) raw.logs[check.name] = log.stdout;
    else raw.gaps.push({ what: `log: ${check.name}`, reason: firstLine(log) });
  }
  return { raw };
}

// ---------------------------------------------------------------------------------------------------------
// GitLab
// ---------------------------------------------------------------------------------------------------------

const GL_JOB_STATES = {
  success: 'pass', failed: 'fail', canceled: 'cancelled', canceling: 'cancelled', skipped: 'skipped', manual: 'neutral',
  created: 'pending', pending: 'pending', running: 'pending', preparing: 'pending', waiting_for_resource: 'pending', scheduled: 'pending',
};
const GL_MERGE = {
  checking: 'computing', unchecked: 'computing', approvals_syncing: 'computing', preparing: 'computing',
  conflict: 'conflict', need_rebase: 'update-required', mergeable: 'mergeable',
};

const isGitLabBot = (user) => user?.bot === true || /(?:^|_)bot(?:_[0-9a-f]+)?$|[-_]bot$|^project_\d+_bot|^group_\d+_bot/i.test(String(user?.username ?? ''));

/** A snapshot from what the GitLab API returned through `glab api`. */
export function normalizeGitLab(raw, { observedAt = new Date().toISOString() } = {}) {
  const { mr } = raw;
  const head = mr.sha ?? mr.diff_refs?.head_sha ?? null;
  const commits = [...(raw.commits ?? [])].reverse().map((c) => ({
    sha: c.id, subject: c.title ?? '', author: c.author_name ?? null, committedAt: c.committed_date ?? null,
  }));
  const gaps = [...(raw.gaps ?? [])];

  const pipeline = mr.head_pipeline ?? null;
  // A merged-results or merge-train pipeline runs on a temporary merge commit. GitLab makes it the head
  // pipeline only when its source revision is the MR's head, so its jobs speak for that head.
  const mergeRef = /^refs\/merge-requests\/\d+\/(?:merge|train)$/.test(String(pipeline?.ref ?? ''));
  const pipelineRevision = mergeRef ? head : pipeline?.sha ?? null;
  const items = (raw.jobs ?? []).map((job) => {
    const state = GL_JOB_STATES[job.status] ?? 'pending';
    const check = {
      name: job.stage ? `${job.stage} / ${job.name}` : job.name,
      state: state === 'fail' && job.allow_failure ? 'neutral' : state,
      revision: pipelineRevision ?? job.commit?.id ?? null,
      required: job.allow_failure ? false : null,
      url: job.web_url ?? null,
    };
    if (check.state === 'fail' && raw.logs?.[job.id] !== undefined) check.log = tail(raw.logs[job.id]);
    return check;
  });
  let checks;
  if (raw.checksError) checks = { status: 'unavailable', reason: raw.checksError, items };
  else if (pipeline && items.length === 0 && raw.jobs === undefined) checks = { status: 'unavailable', reason: 'the pipeline jobs could not be read', items };
  else if (items.length > 0) checks = { status: 'reported', items };
  else if (pipeline) checks = { status: 'awaiting', items };
  else if (raw.ciFile === 'absent') checks = { status: 'none-configured', items };
  else if (raw.ciFile === 'present') checks = { status: 'awaiting', items };
  else checks = { status: 'unavailable', reason: 'no pipeline and the CI configuration could not be read', items };

  const detailed = mr.detailed_merge_status ?? null;
  let state = GL_MERGE[detailed] ?? (detailed ? 'blocked' : 'unknown');
  if (mr.has_conflicts && state !== 'computing') state = 'conflict';
  const approvalsLeft = raw.approvals?.approvals_left;
  const merge = {
    state,
    behindBase: typeof mr.diverged_commits_count === 'number' ? mr.diverged_commits_count > 0 : null,
    approval: {
      required: raw.approvals?.approvals_required ?? null,
      left: approvalsLeft ?? null,
      outstanding: typeof approvalsLeft === 'number' ? approvalsLeft > 0 : detailed === 'not_approved',
    },
    methods: raw.project?.merge_method ? [raw.project.merge_method] : null,
    detail: `detailed_merge_status=${detailed ?? 'null'}${mr.has_conflicts ? ' has_conflicts=true' : ''}`,
  };

  const feedback = [];
  for (const discussion of raw.discussions ?? []) {
    for (const note of discussion.notes ?? []) {
      if (note.system) continue;
      feedback.push({
        id: `note-${note.id}`,
        kind: note.position ? 'review-comment' : 'comment',
        author: { login: note.author?.username ?? null, type: isGitLabBot(note.author) ? 'bot' : 'human' },
        revision: note.position?.head_sha ?? null,
        resolved: note.resolvable ? Boolean(note.resolved) : null,
        outdated: null,
        path: note.position?.new_path ?? null,
        line: note.position?.new_line ?? null,
        body: note.body ?? '',
        url: mr.web_url ? `${mr.web_url}#note_${note.id}` : null,
        createdAt: note.created_at ?? null,
      });
    }
  }

  return {
    format: FORMAT,
    host: 'gitlab',
    observedAt,
    pr: {
      url: mr.web_url, number: mr.iid, repo: raw.repoName ?? null, title: mr.title ?? '',
      state: { opened: 'open', merged: 'merged', closed: 'closed', locked: 'closed' }[mr.state] ?? lower(mr.state),
      draft: Boolean(mr.draft ?? mr.work_in_progress), author: { login: mr.author?.username ?? null, type: isGitLabBot(mr.author) ? 'bot' : 'human' },
      body: mr.description ?? '',
    },
    base: { ref: mr.target_branch ?? '', sha: raw.baseSha ?? mr.diff_refs?.base_sha ?? null },
    head: { ref: mr.source_branch ?? '', sha: head, committedAt: commits.at(-1)?.committedAt ?? null },
    commits,
    checks,
    merge,
    feedback,
    linked: parseWorkItem(mr.description),
    gaps,
  };
}

function collectGitLab(parsed) {
  const project = `projects/${encodeURIComponent(parsed.repo)}`;
  const api = (path) => run('glab', ['api', ...hostnameArgs('gitlab', parsed.hostname), path]);
  const first = api(`${project}/merge_requests/${parsed.number}?include_diverged_commits_count=true`);
  if (!first.ok) return { failed: first };
  const mr = JSON.parse(first.stdout);
  const raw = { mr, repoName: parsed.repo, gaps: [], logs: {} };
  const read = (what, path, { optional404 = false } = {}) => {
    const result = api(path);
    if (result.ok) return JSON.parse(result.stdout || 'null');
    if (optional404 && failureKind(result) === 'not-found') return null;
    raw.gaps.push({ what, reason: firstLine(result) });
    return undefined;
  };
  raw.project = read('policy: merge method', project);
  const branch = read('detail: target branch', `${project}/repository/branches/${encodeURIComponent(mr.target_branch)}`);
  raw.baseSha = branch?.commit?.id ?? null;
  raw.commits = readPages(read, raw.gaps, 'detail: commits', `${project}/merge_requests/${parsed.number}/commits`) ?? [];
  if (mr.head_pipeline?.id) {
    const jobs = readPages(read, raw.gaps, 'checks: pipeline jobs', `${project}/pipelines/${mr.head_pipeline.id}/jobs`);
    if (jobs === undefined) raw.checksError = 'the pipeline jobs could not be read';
    raw.jobs = jobs ?? undefined;
    for (const job of jobs ?? []) {
      if (job.status !== 'failed' || job.allow_failure) continue;
      const log = api(`${project}/jobs/${job.id}/trace`);
      if (log.ok) raw.logs[job.id] = log.stdout;
      else raw.gaps.push({ what: `log: ${job.name}`, reason: firstLine(log) });
    }
  } else if (mr.sha) {
    const path = raw.project?.ci_config_path || '.gitlab-ci.yml';
    if (/^[^@:]+$/.test(path)) {
      const file = read('checks: CI configuration', `${project}/repository/files/${encodeURIComponent(path)}?ref=${mr.sha}`, { optional404: true });
      raw.ciFile = file === undefined ? undefined : file === null ? 'absent' : 'present';
    } else {
      raw.ciFile = 'present';
    }
  }
  raw.approvals = read('detail: approvals', `${project}/merge_requests/${parsed.number}/approvals`);
  raw.discussions = readPages(read, raw.gaps, 'feedback: discussions', `${project}/merge_requests/${parsed.number}/discussions`) ?? [];
  return { raw };
}

// ---------------------------------------------------------------------------------------------------------

/** The snapshot of the PR at `url`, or {status, need, restore, retry} when it cannot be read at all. */
export function collect(url) {
  const parsed = parsePrUrl(url);
  if (!parsed) throw new Error(`${url} is not a GitHub PR or GitLab merge request URL`);
  const { failed, raw } = parsed.host === 'gitlab' ? collectGitLab(parsed) : collectGitHub(parsed);
  if (failed) {
    if (failureKind(failed) === 'not-found') {
      return { status: 'not-found', reason: `${parsed.url} does not exist or is not visible`, need: 'the URL of an existing PR', restore: 'check the URL and pass it again', retry: retryCommand('<PR URL>') };
    }
    return { status: 'unavailable', host: parsed.host, hostname: parsed.hostname, ...accessHelp(parsed.host, parsed.hostname, failed), detail: firstLine(failed), retry: retryCommand(parsed.url) };
  }
  return parsed.host === 'gitlab' ? normalizeGitLab(raw) : normalizeGitHub(raw);
}

function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: { url: { type: 'string' }, output: { type: 'string' } },
  });
  const [command] = positionals;
  if (command !== 'collect' || !options.url) throw new Error(USAGE);
  const result = collect(options.url);
  const text = `${JSON.stringify(result, null, 2)}\n`;
  if (result.format === FORMAT && options.output) {
    writeFileSync(options.output, text);
    console.log(options.output);
  } else {
    process.stdout.write(text);
  }
  if (result.format !== FORMAT) process.exitCode = 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
