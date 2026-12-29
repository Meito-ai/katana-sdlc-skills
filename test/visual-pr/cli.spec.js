import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { fakeClis, withPath } from '../helpers/fake-cli.js';
import { tempRoot } from '../helpers/git-fixture.js';
import { BLOCK_END, BLOCK_START } from '../../src/skills/sdlc/delivery/visual-pr/scripts/contract.mjs';

const CLI_PATH = fileURLToPath(new URL('../../src/skills/sdlc/delivery/visual-pr/scripts/cli.mjs', import.meta.url));
const HEAD_SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';

const CONTENT = [
  '## Summary',
  '',
  '```diff',
  ' scripts/',
  '+└── visual-pr/   # new',
  '```',
  '',
  '## Evidence',
  '',
  '- **Before:** no block',
  '  **After:** block written',
  '',
  '## Merge Danger',
  '',
  '**Door:** two-way',
  '',
  '**Blast Radius:** none',
].join('\n');

// A fake `gh` and `git` on PATH keep the CLI's own wiring under test — argument
// shapes, the sha guard, the block upsert — without touching the network.
const log = (file, value) => `fs.appendFileSync(process.env.FAKE_IO + '/${file}', ${value} + '\\n');`;
const FAKE_GIT = `
  ${log('cwd.txt', 'process.cwd()')}
  if (args[0] === 'rev-parse') return console.log(process.env.FAKE_LOCAL_HEAD);
  process.exitCode = 1;`;
const FAKE_GH = `
  const io = process.env.FAKE_IO;
  ${log('cwd.txt', 'process.cwd()')}
  ${log('gh-calls.txt', "args.join(' ')")}
  if (args[1] === 'edit') return fs.writeFileSync(io + '/edited.md', fs.readFileSync(0));
  if (!fs.existsSync(io + '/no-pr')) return process.stdout.write(fs.readFileSync(io + '/pr.json'));
  console.error('no pull requests found for branch "feat"');
  process.exitCode = 1;`;
const BIN = join(tempRoot(), 'bin');
const FAKES = fakeClis(BIN, { gh: FAKE_GH, git: FAKE_GIT });
const GIT_ONLY = join(tempRoot(), 'bin');
const GIT_ONLY_FAKES = fakeClis(GIT_ONLY, { git: FAKE_GIT });

async function createFixture({ body = '', localHead = HEAD_SHA, prHead = HEAD_SHA } = {}) {
  const directory = tempRoot();
  await writeFile(
    join(directory, 'pr.json'),
    JSON.stringify({ body, headRefOid: prHead, number: 42, url: 'https://github.com/example/repo/pull/42' }),
  );
  return { directory, env: { ...withPath([BIN]), ...FAKES, FAKE_IO: directory, FAKE_LOCAL_HEAD: localHead } };
}

function runCli(args, env, input = CONTENT) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], { encoding: 'utf8', env, input });
}

describe('write', () => {
  test('puts a stamped block above the author text of a description without one', async () => {
    const fixture = await createFixture({ body: 'Closes #12.' });

    const result = runCli(['write'], fixture.env);

    assert.equal(result.status, 0, result.stderr);
    const edited = await readFile(join(fixture.directory, 'edited.md'), 'utf8');
    assert.ok(edited.startsWith(`${BLOCK_START}\n## Summary`));
    assert.match(edited, /visual-pr for `a1b2c3d`/);
    assert.ok(edited.endsWith(`${BLOCK_END}\n\nCloses #12.`));
    assert.match(result.stdout, /^done: https:\/\/github\.com\/example\/repo\/pull\/42 \(created the visual-pr block\)\n$/);
  });

  test('replaces the existing block in place', async () => {
    const body = `Author intro.\n\n${BLOCK_START}\nstale\n${BLOCK_END}\n\nAuthor outro.`;
    const fixture = await createFixture({ body });

    const result = runCli(['write'], fixture.env);

    assert.equal(result.status, 0, result.stderr);
    const edited = await readFile(join(fixture.directory, 'edited.md'), 'utf8');
    assert.ok(edited.startsWith(`Author intro.\n\n${BLOCK_START}\n## Summary`));
    assert.ok(edited.endsWith(`${BLOCK_END}\n\nAuthor outro.`));
    assert.doesNotMatch(edited, /stale/);
    assert.match(result.stdout, /^done: https:\/\/github\.com\/example\/repo\/pull\/42 \(updated the visual-pr block\)\n$/);
  });

  test('refuses to stamp a sha the PR head does not carry', async () => {
    const fixture = await createFixture({ localHead: 'f'.repeat(40) });

    const result = runCli(['write'], fixture.env);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^visual-pr: blocked: local HEAD fffffff is not the PR head a1b2c3d — push first\./);
  });

  test('reports a contract violation without editing the description', async () => {
    const fixture = await createFixture();

    const result = runCli(['write'], fixture.env, CONTENT.replace('**Door:** two-way', '**Door:** maybe'));

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^visual-pr: ## Merge Danger needs a line \*\*Door:\*\*/);
    await assert.rejects(readFile(join(fixture.directory, 'edited.md'), 'utf8'), { code: 'ENOENT' });
  });

  test('reads the content on stdin, and returns blocked: missing content when there is none', async () => {
    const fixture = await createFixture();

    const result = runCli(['write'], fixture.env, '');

    assert.equal(result.status, 1);
    assert.equal(result.stderr, 'visual-pr: blocked: missing content (pass --input <file> or pipe it on stdin)\n');
    await assert.rejects(readFile(join(fixture.directory, 'edited.md'), 'utf8'), { code: 'ENOENT' });
  });

  test('reads the content from a file, as an editor on Windows may save it', async () => {
    const fixture = await createFixture({ body: 'Closes #12.' });
    const input = join(fixture.directory, 'résumé of the change.md');
    await writeFile(input, `\uFEFF${CONTENT.replace('no block', '„žádný“ $HOME `block`').replaceAll('\n', '\r\n')}`);

    const result = runCli(['write', '--input', input], fixture.env, '');

    assert.equal(result.status, 0, result.stderr);
    const edited = await readFile(join(fixture.directory, 'edited.md'), 'utf8');
    assert.ok(edited.startsWith(`${BLOCK_START}\n## Summary\n`));
    assert.ok(edited.includes('- **Before:** „žádný“ $HOME `block`\n'));

    const missing = runCli(['write', '--input', join(fixture.directory, 'none.md')], fixture.env, '');
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /^visual-pr: blocked: cannot read .*none\.md: ENOENT/);
  });

  test('takes no run directory', async () => {
    const fixture = await createFixture();

    const result = runCli(['write', '--run-dir', fixture.directory], fixture.env);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^visual-pr: Usage: cli\.mjs write \[--input <file>\] \[--pr <number> \| --output <path>\] \[--checkout <path>\]/);
  });

  test('returns blocked: missing pull request when the branch has none', async () => {
    const fixture = await createFixture();
    await writeFile(join(fixture.directory, 'no-pr'), '');

    const result = runCli(['write'], fixture.env);

    assert.equal(result.status, 1);
    assert.equal(result.stderr, 'visual-pr: blocked: missing pull request (none for the current branch; pass --pr <number>)\n');
  });

  test('returns blocked with the reason when a marker is broken, and edits nothing', async () => {
    const fixture = await createFixture({ body: `Intro.\n\n${BLOCK_START}\nno end marker` });

    const result = runCli(['write'], fixture.env);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^visual-pr: blocked: The description has 1 start and 0 end visual-pr markers; expected one of each\./);
    await assert.rejects(readFile(join(fixture.directory, 'edited.md'), 'utf8'), { code: 'ENOENT' });
  });

  test('writes nothing but the PR description: no file changes, one gh edit', async () => {
    const fixture = await createFixture({ body: 'Closes #12.' });
    const before = await readdir(fixture.directory, { recursive: true });

    const result = runCli(['write'], fixture.env);

    assert.equal(result.status, 0, result.stderr);
    const added = (await readdir(fixture.directory, { recursive: true })).filter((file) => !before.includes(file));
    assert.deepEqual(added.sort(), ['cwd.txt', 'edited.md', 'gh-calls.txt']);
    const calls = (await readFile(join(fixture.directory, 'gh-calls.txt'), 'utf8')).trim().split('\n');
    assert.deepEqual(calls, ['pr view --json body,headRefOid,number,url', 'pr edit 42 --body-file -']);
  });

  test('accepts a package-manager argument separator', async () => {
    const fixture = await createFixture();

    const result = runCli(['write', '--', '--pr', '42'], fixture.env);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^done: https:\/\/github\.com\/example\/repo\/pull\/42 \(created the visual-pr block\)\n$/);
  });

  test('rejects an unknown command', async () => {
    const fixture = await createFixture();

    const result = runCli(['post'], fixture.env);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^visual-pr: Usage: cli\.mjs write \[--input <file>\] \[--pr <number> \| --output <path>\] \[--checkout <path>\]/);
  });
});

// MEI-248, AC5: with --output the CLI writes the description to a file, and leaves every PR alone.
describe('write --output', () => {
  const outputIn = async (fixture, initial) => {
    const path = join(fixture.directory, 'description.md');
    if (initial !== undefined) await writeFile(path, initial);
    return path;
  };

  test('AC5: writes the stamped block to the path, naming the local HEAD, and calls no gh', async () => {
    const fixture = await createFixture({ localHead: 'b'.repeat(40), prHead: HEAD_SHA });
    const path = await outputIn(fixture);

    const result = runCli(['write', '--output', path], fixture.env);

    assert.equal(result.status, 0, result.stderr);
    const written = await readFile(path, 'utf8');
    assert.ok(written.startsWith(`${BLOCK_START}\n## Summary`));
    assert.ok(written.endsWith(`${BLOCK_END}\n`));
    assert.match(written, /visual-pr for `bbbbbbb`/);
    assert.equal(result.stdout, `done: ${path} (created the visual-pr block)\n`);
    await assert.rejects(readFile(join(fixture.directory, 'gh-calls.txt'), 'utf8'), { code: 'ENOENT' });
    await assert.rejects(readFile(join(fixture.directory, 'edited.md'), 'utf8'), { code: 'ENOENT' });
  });

  test('AC5: works with no gh on PATH at all', async () => {
    const fixture = await createFixture();
    const path = await outputIn(fixture);
    const env = { ...withPath([GIT_ONLY], { env: fixture.env, only: true }), ...GIT_ONLY_FAKES };

    const result = runCli(['write', '--output', path], env);

    assert.equal(result.status, 0, result.stderr);
    assert.match(await readFile(path, 'utf8'), new RegExp(BLOCK_START));
  });

  test('AC5: puts the block above the author text already in the file, and refreshes it in place', async () => {
    const fixture = await createFixture();
    const path = await outputIn(fixture, 'Closes #12.');

    assert.equal(runCli(['write', '--output', path], fixture.env).status, 0);
    const first = await readFile(path, 'utf8');
    assert.ok(first.endsWith(`${BLOCK_END}\n\nCloses #12.\n`));

    const again = runCli(['write', '--output', path], fixture.env);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(await readFile(path, 'utf8'), first);
    assert.match(again.stdout, /\(updated the visual-pr block\)\n$/);
  });

  test('keeps the CRLF line endings of a file, around and inside the block', async () => {
    const fixture = await createFixture();
    const path = await outputIn(fixture, 'Intro\r\n\r\nCloses #12.\r\n');

    assert.equal(runCli(['write', '--output', path], fixture.env).status, 0);
    const first = await readFile(path, 'utf8');
    assert.ok(first.endsWith(`${BLOCK_END}\r\n\r\nIntro\r\n\r\nCloses #12.\r\n`));
    assert.doesNotMatch(first, /[^\r]\n/);

    assert.equal(runCli(['write', '--output', path], fixture.env).status, 0);
    assert.equal(await readFile(path, 'utf8'), first);
  });

  test('AC5: a contract violation or missing content leaves the file as it was', async () => {
    const fixture = await createFixture();
    const path = await outputIn(fixture, 'Closes #12.');

    const broken = runCli(['write', '--output', path], fixture.env, CONTENT.replace('**Door:** two-way', '**Door:** maybe'));
    assert.equal(broken.status, 1);
    const empty = runCli(['write', '--output', path], fixture.env, '');
    assert.match(empty.stderr, /blocked: missing content/);
    assert.equal(await readFile(path, 'utf8'), 'Closes #12.');
  });

  test('AC5: a broken marker in the file blocks, and leaves it as it was', async () => {
    const fixture = await createFixture();
    const path = await outputIn(fixture, `${BLOCK_START}\nno end marker`);

    const result = runCli(['write', '--output', path], fixture.env);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^visual-pr: blocked: The description has 1 start and 0 end visual-pr markers/);
    assert.equal(await readFile(path, 'utf8'), `${BLOCK_START}\nno end marker`);
  });

  test('AC5: a path that cannot be written is `blocked`, so a caller can route on it', async () => {
    const fixture = await createFixture();

    const result = runCli(['write', '--output', join(fixture.directory, 'missing-dir', 'description.md')], fixture.env);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^visual-pr: blocked: cannot write .*description\.md: ENOENT/);
  });

  test('AC5: --output and --pr together are a usage error', async () => {
    const fixture = await createFixture();

    const result = runCli(['write', '--output', await outputIn(fixture), '--pr', '42'], fixture.env);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^visual-pr: .*--output .*--pr/);
  });
});

// MEI-303: a work item across repos opens one PR per repo, each from its own worktree, so the CLI runs
// git and gh in the checkout it is given rather than where it was started.
describe('write --checkout', () => {
  test('runs git and gh in the checkout, for a PR and for an output file', async () => {
    const fixture = await createFixture();
    const checkout = tempRoot();

    const result = runCli(['write', '--checkout', checkout], fixture.env);
    assert.equal(result.status, 0, result.stderr);
    const ran = (await readFile(join(fixture.directory, 'cwd.txt'), 'utf8')).trim().split('\n');
    const real = realpathSync.native(checkout);
    assert.ok(ran.length >= 3, 'git rev-parse, gh pr view and gh pr edit ran');
    assert.ok(ran.every((dir) => dir === real), `every command ran in the checkout: ${ran.join(', ')}`);

    const path = join(fixture.directory, 'description.md');
    const file = runCli(['write', '--checkout', checkout, '--output', path], fixture.env);
    assert.equal(file.status, 0, file.stderr);
  });

  test('a checkout that does not exist is blocked', async () => {
    const fixture = await createFixture();
    const result = runCli(['write', '--checkout', join(fixture.directory, 'missing')], fixture.env);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /blocked: checkout .*missing is not a directory/);
  });
});
