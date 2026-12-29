import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { fakeClis, withPath } from '../helpers/fake-cli.js';
import { tempRoot } from '../helpers/git-fixture.js';

const ENTRY = readFileSync(
  new URL('../../src/skills/paas/paas-pulumi-infra-setup/templates/mcp-entry.yml', import.meta.url),
  'utf8',
);
// The entry's last argument is a folded block: YAML joins its lines with spaces.
const PROGRAM = ENTRY.split('- >-')[1].trim().split(/\r?\n\s*/).join(' ');

describe('the Pulumi MCP entry', () => {
  const start = (token) => {
    const home = tempRoot();
    const bin = join(home, 'bin');
    const fakes = fakeClis(bin, {
      npm: "fs.writeFileSync(process.env.FAKE_LOG, JSON.stringify({ args, token: process.env.PULUMI_AUTH, cwd: process.cwd() })); process.exitCode = 3;",
    });
    mkdirSync(join(home, '.pulumi'));
    writeFileSync(join(home, '.pulumi', 'credentials.json'), JSON.stringify({ accessTokens: { 'https://api.pulumi.com': 'from-login' } }));
    const env = { ...withPath([bin]), ...fakes, HOME: home, USERPROFILE: home, FAKE_LOG: join(home, 'log.json') };
    delete env.PULUMI_ACCESS_TOKEN;
    if (token) env.PULUMI_ACCESS_TOKEN = token;
    const { status, stderr } = spawnSync(process.execPath, ['-e', PROGRAM], { env, encoding: 'utf8' });
    assert.equal(status, 3, stderr);
    return { home: realpathSync.native(home), ...JSON.parse(readFileSync(env.FAKE_LOG, 'utf8')) };
  };

  test('hands the token over in the environment, never as an argument, and runs npm in the home folder', () => {
    const run = start('from-env');
    assert.equal(run.token, 'Bearer from-env');
    assert.equal(run.args.at(-1), 'Authorization:${PULUMI_AUTH}');
    assert.doesNotMatch(run.args.join(' '), /from-env/);
    assert.equal(run.cwd, run.home);
  });

  test("falls back to the Pulumi CLI's own login", () => {
    assert.equal(start().token, 'Bearer from-login');
  });
});
