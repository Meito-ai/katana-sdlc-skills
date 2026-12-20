import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { BLOCK_END, BLOCK_START } from '../../src/skills/sdlc/delivery/visual-pr/scripts/contract.mjs';

const CLI_PATH = new URL('../../src/skills/sdlc/delivery/visual-pr/scripts/cli.mjs', import.meta.url).pathname;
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
const FAKE_GH = `#!/bin/sh
printf '%s\\n' "$*" >> "$FAKE_IO/gh-calls.txt"
if [ "$1" = "pr" ] && [ "$2" = "view" ] && [ -f "$FAKE_IO/no-pr" ]; then
  echo 'no pull requests found for branch "feat"' >&2
  exit 1
fi
if [ "$1" = "pr" ] && [ "$2" = "view" ]; then
  cat "$FAKE_IO/pr.json"
  exit 0
fi
if [ "$1" = "pr" ] && [ "$2" = "edit" ]; then
  printf '%s\\n' "$*" > "$FAKE_IO/edit-args.txt"
  cat > "$FAKE_IO/edited.md"
  exit 0
fi
echo "unexpected gh invocation: $*" >&2
exit 1
`;

const FAKE_GIT = `#!/bin/sh
if [ "$1" = "rev-parse" ]; then
  printf '%s\\n' "$FAKE_LOCAL_HEAD"
  exit 0
fi
echo "unexpected git invocation: $*" >&2
exit 1
`;

async function createFixture({ body = '', localHead = HEAD_SHA, prHead = HEAD_SHA } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'visual-pr-'));
  await writeFile(join(directory, 'gh'), FAKE_GH);
  await writeFile(join(directory, 'git'), FAKE_GIT);
  await chmod(join(directory, 'gh'), 0o755);
  await chmod(join(directory, 'git'), 0o755);
  await writeFile(
    join(directory, 'pr.json'),
    JSON.stringify({ body, headRefOid: prHead, number: 42, url: 'https://github.com/example/repo/pull/42' }),
  );

  return {
    directory,
    env: {
      ...process.env,
      FAKE_IO: directory,
      FAKE_LOCAL_HEAD: localHead,
      PATH: `${directory}:${process.env.PATH}`,
    },
  };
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
    assert.equal(await readFile(join(fixture.directory, 'edit-args.txt'), 'utf8'), 'pr edit 42 --body-file -\n');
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
    assert.equal(result.stderr, 'visual-pr: blocked: missing content (pipe it on stdin)\n');
    await assert.rejects(readFile(join(fixture.directory, 'edited.md'), 'utf8'), { code: 'ENOENT' });
  });

  test('takes no run directory', async () => {
    const fixture = await createFixture();

    const result = runCli(['write', '--run-dir', fixture.directory], fixture.env);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^visual-pr: Usage: cli\.mjs write \[--pr <number> \| --output <path>\] \[--checkout <path>\] < content\.md/);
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
    assert.deepEqual(added.sort(), ['edit-args.txt', 'edited.md', 'gh-calls.txt']);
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
    assert.match(result.stderr, /^visual-pr: Usage: cli\.mjs write \[--pr <number> \| --output <path>\] \[--checkout <path>\] < content\.md/);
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
    await rm(join(fixture.directory, 'gh'));
    const path = await outputIn(fixture);
    const env = { ...fixture.env, PATH: `${fixture.directory}:/usr/bin:/bin` };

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
  const logCwd = (script) => script.replace('#!/bin/sh\n', '#!/bin/sh\npwd -P >> "$FAKE_IO/cwd.txt"\n');

  test('runs git and gh in the checkout, for a PR and for an output file', async () => {
    const fixture = await createFixture();
    await writeFile(join(fixture.directory, 'gh'), logCwd(FAKE_GH));
    await writeFile(join(fixture.directory, 'git'), logCwd(FAKE_GIT));
    const checkout = await mkdtemp(join(tmpdir(), 'visual-pr-checkout-'));

    const result = runCli(['write', '--checkout', checkout], fixture.env);
    assert.equal(result.status, 0, result.stderr);
    const ran = (await readFile(join(fixture.directory, 'cwd.txt'), 'utf8')).trim().split('\n');
    const real = spawnSync('pwd', ['-P'], { cwd: checkout, encoding: 'utf8' }).stdout.trim();
    assert.ok(ran.length >= 3, 'git rev-parse, gh pr view and gh pr edit ran');
    assert.ok(ran.every((dir) => dir === real), `every command ran in the checkout: ${ran.join(', ')}`);

    const path = join(fixture.directory, 'description.md');
    const file = runCli(['write', '--checkout', checkout, '--output', path], fixture.env);
    assert.equal(file.status, 0, file.stderr);
    await rm(checkout, { recursive: true, force: true });
  });

  test('a checkout that does not exist is blocked', async () => {
    const fixture = await createFixture();
    const result = runCli(['write', '--checkout', join(fixture.directory, 'missing')], fixture.env);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /blocked: checkout .*missing is not a directory/);
  });
});
