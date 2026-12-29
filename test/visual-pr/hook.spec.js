import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cp, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { fakeClis, withPath } from '../helpers/fake-cli.js';
import { tempRoot } from '../helpers/git-fixture.js';
import { BLOCK_END, BLOCK_START, readStamp, renderStampLine } from '../../src/skills/sdlc/delivery/visual-pr/scripts/contract.mjs';

const HOOK_PATH = fileURLToPath(new URL('../../src/skills/sdlc/delivery/visual-pr/scripts/hook.mjs', import.meta.url));
const HEAD_SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const OLD_SHA = 'f'.repeat(40);

function stampedBody(sha) {
  return `${BLOCK_START}\n## Summary\n\n${renderStampLine(sha)}\n${BLOCK_END}\n\nAuthor text.`;
}

// A fake `gh` and `git` on PATH: `gh pr view` prints the PR from a file, or
// fails like gh does on a branch without a PR when the file is absent.
const BIN = join(tempRoot(), 'bin');
const FAKES = fakeClis(BIN, {
  gh: `
    const answer = process.env.FAKE_IO + '/pr.json';
    if (args[0] === 'pr' && args[1] === 'view' && fs.existsSync(answer)) return process.stdout.write(fs.readFileSync(answer));
    console.error('no pull requests found');
    process.exitCode = 1;`,
  git: `
    if (args[0] === 'rev-parse') return console.log(process.env.FAKE_LOCAL_HEAD);
    process.exitCode = 1;`,
});

async function createFixture({ pullRequest } = {}) {
  const directory = tempRoot();
  if (pullRequest) {
    await writeFile(join(directory, 'pr.json'), JSON.stringify({ number: 6, state: 'OPEN', ...pullRequest }));
  }
  return { directory, env: { ...withPath([BIN]), ...FAKES, FAKE_IO: directory, FAKE_LOCAL_HEAD: HEAD_SHA } };
}

function runHook(payload, fixture) {
  const input = JSON.stringify({ cwd: fixture.directory, tool_name: 'Bash', ...payload });
  return spawnSync(process.execPath, [HOOK_PATH], { encoding: 'utf8', env: fixture.env, input });
}

function additionalContext(result) {
  return JSON.parse(result.stdout).hookSpecificOutput.additionalContext;
}

describe('hook', () => {
  test('reminds the agent when a push leaves the stamp behind HEAD', async () => {
    const fixture = await createFixture({ pullRequest: { body: stampedBody(OLD_SHA) } });

    const result = runHook({ tool_input: { command: 'git add -A && git commit -m x && git push -q' } }, fixture);

    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).hookSpecificOutput.hookEventName, 'PostToolUse');
    assert.equal(
      additionalContext(result),
      "PR #6's description is stamped `fffffff` but HEAD is `a1b2c3d`. Refresh it with the visual-pr skill.",
    );
  });

  test('asks for a block when a PR is created without one', async () => {
    const fixture = await createFixture({ pullRequest: { body: 'Written by hand.' } });

    const result = runHook({ tool_input: { command: 'gh pr create --title T --body "Written by hand."' } }, fixture);

    assert.equal(result.status, 0);
    assert.match(additionalContext(result), /^PR #6 has no visual-pr block/);
  });

  test('stays silent when the stamp names HEAD', async () => {
    const fixture = await createFixture({ pullRequest: { body: stampedBody(HEAD_SHA) } });

    const result = runHook({ tool_input: { command: 'git push' } }, fixture);

    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
  });

  test('stays silent for a closed or merged PR', async () => {
    const fixture = await createFixture({ pullRequest: { body: stampedBody(OLD_SHA), state: 'MERGED' } });

    const result = runHook({ tool_input: { command: 'git push' } }, fixture);

    assert.equal(result.stdout, '');
  });

  test('stays silent when the branch has no PR', async () => {
    const fixture = await createFixture();

    const result = runHook({ tool_input: { command: 'git push -u origin feat-x' } }, fixture);

    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
  });

  test('reminds after a push or a new PR from the PowerShell tool too', async () => {
    const fixture = await createFixture({ pullRequest: { body: stampedBody(OLD_SHA) } });

    for (const command of [
      'git push',
      "Set-Location 'C:\\My Repo'; git.exe push -u origin HEAD",
      'gh.exe pr create --body-file $body',
      'Git Push',
      '& "C:\\Program Files\\Git\\cmd\\git.exe" -C \'..\\my repo\' push',
      'if ($?) { gh -R acme/shop pr create --fill }',
      '$url = gh pr create --fill',
      '$out=git push 2>&1',
      'Set-Location "C:\\my repo\\"; git push origin "a"',
      "$body = @'\nIt's done\n'@\ngit push",
      'git `\r\n  push',
      "<# Don't wait #> git push origin 'x'",
    ]) {
      const result = runHook({ tool_name: 'PowerShell', tool_input: { command } }, fixture);
      assert.match(additionalContext(result), /^PR #6's description is stamped/, command);
    }
  });

  test('finds a push after options, assignments, line breaks and a quoted commit message', async () => {
    const fixture = await createFixture({ pullRequest: { body: stampedBody(OLD_SHA) } });

    for (const command of [
      'git -C "../x y" -c a.b=c --no-pager push',
      'GIT_TRACE=1 /usr/bin/git push',
      'npm test && \\\n  git push',
      '(cd web && git push)',
      'url="$(gh pr create --title "a b" --fill)"',
      'if ! git push; then echo failed; fi',
      'timeout 60 git push',
      'env -u GITHUB_TOKEN gh pr create --fill',
      "# Let's push\ngit push 2>&1 | grep -v '^remote'",
      'git -C ${dir} push',
      "git commit -F - <<'EOF' && git push\nIt's done\nEOF",
      `git commit -m "$(cat <<'EOF'\nfix: don't say "done"\nEOF\n)" && git push`,
    ]) {
      assert.match(additionalContext(runHook({ tool_input: { command } }, fixture)), /^PR #6/, command);
    }
  });

  test('ignores commands that neither push nor open a PR', async () => {
    const fixture = await createFixture({ pullRequest: { body: stampedBody(OLD_SHA) } });

    for (const command of [
      'git status',
      'gh pr view 6',
      'git pushd',
      'echo "git-push"',
      'git commit -m "explain git push"',
      "rg 'gh pr create' docs; echo git push",
      'git push-notes',
      'git stash push',
      'git log # ; git push',
      'gh pr edit 6 --body "run (git push)"',
      "git commit -F - <<'EOF'\nIt's how to\ngit push\nEOF",
    ]) {
      assert.equal(runHook({ tool_input: { command } }, fixture).stdout, '', command);
    }
    assert.equal(runHook({ tool_name: 'Write', tool_input: { command: 'git push' } }, fixture).stdout, '');
  });

  test('stays silent on input it cannot parse', async () => {
    const fixture = await createFixture();

    const result = spawnSync(process.execPath, [HOOK_PATH], { encoding: 'utf8', env: fixture.env, input: 'not json' });

    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
  });

  test('the entry setup writes runs the installed hook, and stays silent where there is none', async () => {
    const guide = readFileSync(new URL('../../src/skills/setup-katana-skills/visual-pr.md', import.meta.url), 'utf8');
    const entry = JSON.parse(guide.split('```json')[1].split('```')[0]);
    const { command, args } = entry.hooks[0];
    const { env } = await createFixture({ pullRequest: { body: stampedBody(OLD_SHA) } });
    const project = join(tempRoot(), "it's a Żółw $HOME");
    // As the harness does: no shell, and the project's path filled into each argument.
    const start = () =>
      spawnSync(command, args.map((arg) => arg.replace('${CLAUDE_PROJECT_DIR}', () => project)), {
        encoding: 'utf8',
        env,
        input: JSON.stringify({ tool_name: 'PowerShell', tool_input: { command: 'git push' } }),
      });

    const absent = start();
    assert.deepEqual([absent.status, absent.stdout, absent.stderr], [0, '', '']);

    await cp(dirname(HOOK_PATH), join(project, '.claude/skills/visual-pr/scripts'), { recursive: true });
    assert.match(additionalContext(start()), /^PR #6's description is stamped/);
    assert.deepEqual(entry.matcher.split('|'), ['Bash', 'PowerShell']);
  });
});

describe('readStamp', () => {
  test('reads the short sha from a stamped description', () => {
    assert.equal(readStamp(stampedBody(HEAD_SHA)), 'a1b2c3d');
  });

  test('returns null for a description without a block', () => {
    assert.equal(readStamp('Closes #12.'), null);
    assert.equal(readStamp(null), null);
  });
});
