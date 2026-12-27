import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// merged.mjs answers one question from live host data: is every required PR/MR merged into the base
// it was meant for? Exit 0 is the only answer that lets check-merge move an issue.

const script = fileURLToPath(new URL('../../src/skills/sdlc/delivery/check-merge/scripts/merged.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'katana-check-merge-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const API = 'https://github.com/acme/api/pull/3';
const WEB = 'https://gitlab.com/acme/platform/web/-/merge_requests/5';

const bin = join(dir, 'bin');
mkdirSync(bin);
for (const tool of ['gh', 'glab']) {
  writeFileSync(
    join(bin, tool),
    `#!${process.execPath}
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_LOG, JSON.stringify({ tool: ${JSON.stringify(tool)}, args }) + '\\n');
const repo = args.indexOf('-R');
const key = repo === -1 ? args[2] : args[repo + 1] + '/-/merge_requests/' + args[2];
const answer = JSON.parse(readFileSync(process.env.FAKE_STATE, 'utf8'))[key];
if (answer === undefined) { console.error('HTTP 502: bad gateway'); process.exit(1); }
console.log(typeof answer === 'string' ? answer : JSON.stringify(answer));
`,
  );
  chmodSync(join(bin, tool), 0o755);
}

const gh = (over = {}) => ({ url: API, state: 'MERGED', baseRefName: 'main', mergedAt: '2026-12-01T10:00:00Z', ...over });
const gl = (over = {}) => ({ web_url: WEB, state: 'merged', target_branch: 'main', merged_at: '2026-12-01T11:00:00Z', ...over });

let count = 0;
function run(args, hosts, path = bin) {
  const state = join(dir, `state-${count}.json`);
  const log = join(dir, `log-${count++}.jsonl`);
  writeFileSync(state, JSON.stringify(hosts));
  writeFileSync(log, '');
  const res = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: { PATH: path, FAKE_STATE: state, FAKE_LOG: log },
  });
  return {
    status: res.status,
    stderr: res.stderr,
    report: res.stdout ? JSON.parse(res.stdout) : null,
    calls: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)),
  };
}
const BOTH = ['--pr', API, '--base', 'main', '--pr', WEB, '--base', 'main'];

describe('merged.mjs', () => {
  test('passes only when every required PR and MR is merged into its intended base', () => {
    const { status, report, calls } = run(BOTH, { [API]: gh(), [WEB]: gl() });
    assert.equal(status, 0);
    assert.equal(report.merged, true);
    assert.deepEqual(report.prs.map((pr) => [pr.url, pr.state, pr.ok]), [[API, 'merged', true], [WEB, 'merged', true]]);
    assert.ok(calls.every(({ args }) => args[1] === 'view'), 'only reads the host');
  });

  const blockers = [
    ['an open or reopened PR', { [API]: gh(), [WEB]: gl({ state: 'opened', merged_at: null }) }, /open/],
    ['a PR closed without merging', { [API]: gh({ state: 'CLOSED', mergedAt: null }), [WEB]: gl() }, /closed without merging/],
    ['a PR merged into another base', { [API]: gh({ baseRefName: 'develop' }), [WEB]: gl() }, /develop.*main/],
    ['an unreachable host', { [API]: gh() }, /502/],
    ['an unreadable answer', { [API]: 'not json', [WEB]: gl() }, /not JSON/],
    ['an answer with no base branch', { [API]: gh({ baseRefName: undefined }), [WEB]: gl() }, /missing/],
    ['an answer about a different PR', { [API]: gh({ url: 'https://github.com/acme/api/pull/4' }), [WEB]: gl() }, /different/],
  ];
  for (const [name, hosts, reason] of blockers) {
    test(`${name} blocks the set and is named`, () => {
      const { status, report } = run(BOTH, hosts);
      assert.equal(status, 1);
      assert.equal(report.merged, false);
      const blocked = report.prs.filter((pr) => !pr.ok);
      assert.equal(blocked.length, 1);
      assert.match(blocked[0].reason, reason);
    });
  }

  test('a missing host CLI blocks instead of passing', () => {
    const empty = join(dir, 'empty-bin');
    mkdirSync(empty);
    const { status, report } = run(['--pr', API, '--base', 'main'], {}, empty);
    assert.equal(status, 1);
    assert.match(report.prs[0].reason, /gh is not installed/);
  });

  for (const [name, args] of [
    ['no PR at all', []],
    ['a PR with no intended base', ['--pr', API]],
    ['an empty base', ['--pr', API, '--base', '']],
    ['a URL that is not a PR', ['--pr', 'https://github.com/acme/api/issues/3', '--base', 'main']],
    ['a URL with a query', ['--pr', `${API}?$(id)`, '--base', 'main']],
    ['a URL with a fragment', ['--pr', `${API}#$(id)`, '--base', 'main']],
    ['a repo name with shell characters', ['--pr', 'https://github.com/acme/$(id)/pull/3', '--base', 'main']],
    ['a plain http URL', ['--pr', API.replace('https', 'http'), '--base', 'main']],
    ['the same PR twice', ['--pr', API, '--base', 'main', '--pr', API, '--base', 'main']],
  ]) {
    test(`${name} is a usage error, never a pass`, () => {
      const { status, calls } = run(args, { [API]: gh() });
      assert.equal(status, 2);
      assert.deepEqual(calls, []);
    });
  }
});
