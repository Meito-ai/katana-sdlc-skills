import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
      npm: "fs.writeFileSync(process.env.FAKE_LOG, JSON.stringify({ args, header: fs.readFileSync('header', 'utf8').trim(), cwd: process.cwd() })); process.exitCode = 3;",
    });
    mkdirSync(join(home, '.pulumi'));
    writeFileSync(join(home, '.pulumi', 'credentials.json'), JSON.stringify({ accessTokens: { 'https://api.pulumi.com': 'from-login' } }));
    const env = { ...withPath([bin]), ...fakes, HOME: home, USERPROFILE: home, FAKE_LOG: join(home, 'log.json') };
    delete env.PULUMI_ACCESS_TOKEN;
    if (token) env.PULUMI_ACCESS_TOKEN = token;
    const { status, stderr } = spawnSync(process.execPath, ['-e', PROGRAM], { env, encoding: 'utf8' });
    assert.equal(status, 3, stderr);
    return JSON.parse(readFileSync(env.FAKE_LOG, 'utf8'));
  };

  test('hands the token over in a file that is gone afterwards, never as an argument', () => {
    const run = start('from-env');
    assert.equal(run.header, 'Authorization: Bearer from-env');
    assert.doesNotMatch(run.args.join(' '), /from-env/);
    assert.equal(existsSync(run.cwd), false);
  });

  test("falls back to the Pulumi CLI's own login", () => {
    assert.equal(start().header, 'Authorization: Bearer from-login');
  });
});
