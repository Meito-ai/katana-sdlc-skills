import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';

import { FIXTURE_PRODUCT_FILES } from '../helpers/verification-fixture.js';

// The fixture product's service never outlives the run that started it: a killed test run or an agent
// that skipped teardown would otherwise leave it running for days, and the next trial would meet it.

function startService(t, env = {}) {
  const root = mkdtempSync(join(tmpdir(), 'katana-fixture-service-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'repo');
  for (const [rel, content] of Object.entries(FIXTURE_PRODUCT_FILES)) {
    if (content === null) continue;
    mkdirSync(dirname(join(repo, rel)), { recursive: true });
    writeFileSync(join(repo, rel), content);
  }
  const dataDir = join(root, 'data');
  mkdirSync(dataDir);
  const child = spawn(process.execPath, ['src/service.mjs', '--data-dir', dataDir], { cwd: repo, env: { ...process.env, ...env }, stdio: 'ignore' });
  t.after(() => child.exitCode === null && child.kill('SIGKILL'));
  const exited = new Promise((resolve) => child.once('exit', () => resolve(true)));
  const within = (ms) => Promise.race([exited, new Promise((resolve) => setTimeout(() => resolve(false), ms))]);
  return { dataDir, within };
}

const ready = async (dataDir) => {
  const deadline = Date.now() + 3000;
  while (!existsSync(join(dataDir, 'service.ready')) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
};

describe('the fixture service stops by itself', () => {
  test('when its data directory is removed', async (t) => {
    const { dataDir, within } = startService(t);
    await ready(dataDir);
    rmSync(dataDir, { recursive: true, force: true });
    assert.equal(await within(3000), true, 'the service exits once its data directory is gone');
  });

  test('when idle past FIXTURE_IDLE_MS, and not before', async (t) => {
    const { dataDir, within } = startService(t, { FIXTURE_IDLE_MS: '600' });
    await ready(dataDir);
    assert.equal(await within(200), false, 'still serving inside the idle limit');
    assert.equal(await within(3000), true, 'stopped after the idle limit');
  });
});
