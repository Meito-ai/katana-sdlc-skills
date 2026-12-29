import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { skillHash } from '../../scripts/sync-readme.js';

const SKILL_MD = (description = 'Scores work.') =>
  `---\nname: wsjf\ndescription: "${description}"\n---\n\n# WSJF\n\nBody.\n`;
const APM_YML = (version, ref) =>
  `# A comment\nname: thing\nversion: ${version}\ndependencies:\n  apm:\n    - git: owner/repo\n      ref: "${ref}"  # why\n`;

const WSJF = 'src/skills/sdlc/planning/wsjf';

describe('skillHash', () => {
  test('changes with the description and with the dependencies', () => {
    const base = skillHash(SKILL_MD('Scores work.'), APM_YML('0.2.3', '^1.3.2'));
    assert.notEqual(skillHash(SKILL_MD('Scores and ranks work.'), APM_YML('0.2.3', '^1.3.2')), base);
    assert.notEqual(skillHash(SKILL_MD('Scores work.'), APM_YML('0.2.3', '^1.4.0')), base);
  });

  test('ignores the version a release bumps, comments and the SKILL.md body', () => {
    const base = skillHash(SKILL_MD('Scores work.'), APM_YML('0.2.3', '^1.3.2'));
    assert.equal(skillHash(SKILL_MD('Scores work.'), APM_YML('0.3.0', '^1.3.2')), base);
    assert.equal(skillHash(SKILL_MD('Scores work.').replace('Body.', 'Other body.'), APM_YML('0.2.3', '^1.3.2')), base);
    assert.equal(
      skillHash(SKILL_MD('Scores work.'), APM_YML('0.2.3', '^1.3.2').replace('  # why', '  # because')),
      base,
    );
  });

  test('a skill without an apm.yml hashes its description alone', () => {
    assert.match(skillHash(SKILL_MD('Scores work.'), null), /^[0-9a-f]{12}$/);
  });
});

const SYNC = new URL('../../scripts/sync-readme.js', import.meta.url).pathname;

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'katana-catalog-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const write = (path, value) => writeFileSync(join(cwd, path), value);
  const read = (path) => readFileSync(join(cwd, path), 'utf8');
  const run = (...args) => spawnSync(process.execPath, [SYNC, ...args], { cwd, encoding: 'utf8' });
  mkdirSync(join(cwd, WSJF), { recursive: true });
  write(WSJF + '/SKILL.md', SKILL_MD());
  write('README.md', [
    '# Example',
    '<!-- catalog:start -->',
    '- **[`wsjf`](./src/skills/sdlc/planning/wsjf)** — Ranks work.',
    '<!-- catalog:end -->',
  ].join('\n'));
  return { cwd, read, write, run };
}

describe('catalog stamping', () => {
  test('stamps entries explicitly and detects a changed description', (t) => {
    const { read, write, run } = fixture(t);
    assert.match(run().stderr, /no stamp/);
    assert.equal(run('--stamp').status, 0);
    assert.equal(run().status, 0);
    const readme = read('README.md');
    assert.equal(run('--stamp').status, 0);
    assert.equal(read('README.md'), readme);
    write(WSJF + '/SKILL.md', SKILL_MD('Scores and ranks backlog work.'));
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /README\.md.*wsjf.*stale/);
    assert.equal(read('README.md'), readme);
  });
});

test('flags missing, duplicate and mismatched entries', (t) => {
  const { read, write, run } = fixture(t);
  const item = read('README.md').split('\n')[2];
  write('README.md', read('README.md').replace(item, [item, item, item.replace('`wsjf`', '`wrong`')].join('\n')));
  const result = run('--stamp');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /README\.md.*wsjf.*duplicate/);
  assert.match(result.stderr, /README\.md.*wrong/);
});

test('reviewing a stamp cannot hide missing credits or outdated upstream requirements', (t) => {
  const { write, read, run } = fixture(t);
  write(WSJF + '/SKILL.md', SKILL_MD().replace('name: wsjf', [
    'name: wsjf',
    'metadata:',
    '  adapted-from: "https://github.com/example/tools/tree/main/scorer"',
    '  adapted-license: "MIT, Example"',
  ].join('\n')));
  write(WSJF + '/apm.yml', APM_YML('0.2.3', '^1.3.2') + '      skills:\n        - data/scorer\n');
  const readme = read('README.md');
  write('README.md', readme.replace('Ranks work.', 'Uses `owner/repo` `^1.2.0`. Ranks work.'));
  const result = run('--stamp');
  assert.equal(result.status, 1);
  for (const token of ['example/tools', 'MIT', '^1.3.2', 'scorer']) {
    assert.ok(result.stderr.includes(token), result.stderr);
  }
  write('README.md', readme.replace('Ranks work.', 'Adapted from example/tools (MIT). Uses `owner/repo` `^1.3.2` `scorer`. Ranks work.'));
  assert.equal(run('--stamp').status, 0);
  assert.equal(run().status, 0);
});

test('rejects a second catalog even if the first one is still in sync', (t) => {
  const { write, read, run } = fixture(t);
  assert.equal(run('--stamp').status, 0);
  write('README.md', read('README.md').repeat(2));
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /README\.md.*catalog:start/);
});

test('each catalog entry names its own sibling requirements', (t) => {
  const { cwd, write, read, run } = fixture(t);
  const intake = 'src/skills/sdlc/planning/intake';
  const tracker = 'src/skills/sdlc/tracker/issue-tracker';
  mkdirSync(join(cwd, intake), { recursive: true });
  mkdirSync(join(cwd, tracker), { recursive: true });
  write(intake + '/SKILL.md', '# Intake\n\n## Requirements\n\n- **`issue-tracker`**\n');
  write(tracker + '/SKILL.md', '# Issue tracker\n');
  const catalog = read('README.md').replace('<!-- catalog:start -->', [
    '<!-- catalog:start -->',
    '- **[`intake`](./src/skills/sdlc/planning/intake)** — Routes requests.',
    '- **[`issue-tracker`](./src/skills/sdlc/tracker/issue-tracker)** — Reads tracker items.',
  ].join('\n'));
  write('README.md', catalog);
  const result = run('--stamp');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /intake.*issue-tracker/);
  write('README.md', catalog.replace('Routes requests.', 'Uses `issue-tracker`.'));
  assert.equal(run('--stamp').status, 0);
  assert.equal(run().status, 0);
});

test('requires a license per adapted project even when several share a license', (t) => {
  const { write, read, run } = fixture(t);
  write(WSJF + '/SKILL.md', SKILL_MD().replace('name: wsjf', [
    'name: wsjf',
    'metadata:',
    '  adapted-from: "https://github.com/mattpocock/skills; https://github.com/anthropics/claude-code-security-review"',
    '  adapted-license: "MIT, Matt Pocock; MIT, Anthropic"',
  ].join('\n')));
  const readme = read('README.md').replace('Ranks work.',
    'Adapted from `mattpocock/skills` (MIT) and `anthropics/claude-code-security-review`. Ranks work.');
  write('README.md', readme);
  const result = run('--stamp');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /wsjf.*anthropics\/claude-code-security-review.*MIT/);
  write('README.md', readme.replace('review`.', 'review` (MIT).'));
  assert.equal(run('--stamp').status, 0);
});

test('folder dependencies require path leaf names and ignore per-dependency targets lists', (t) => {
  const { write, read, run } = fixture(t);
  write(
    WSJF + '/apm.yml',
    [
      'name: wsjf',
      'version: 0.24.0',
      'dependencies:',
      '  apm:',
      '    - git: pbakaus/impeccable',
      '      path: .agents/skills/impeccable',
      '      ref: skill-v4.13.22',
      '      targets:',
      '        - agent-skills',
      '        - codex',
      '    - git: anthropics/knowledge-work-plugins',
      '      path: design/skills/design-critique',
      '      ref: cda82fc853026cda5cfac488ea6d931cf5c89859',
    ].join('\n') + '\n',
  );
  const missing = run('--stamp');
  assert.equal(missing.status, 1);
  for (const token of ['pbakaus/impeccable', 'skill-v4.13.22', 'impeccable', 'anthropics/knowledge-work-plugins', 'design-critique']) {
    assert.ok(missing.stderr.includes(token), missing.stderr);
  }
  assert.doesNotMatch(missing.stderr, /agent-skills|codex/);
  write(
    'README.md',
    read('README.md').replace(
      'Ranks work.',
      'Uses `impeccable` (`pbakaus/impeccable` `skill-v4.13.22`) and `design-critique` (`anthropics/knowledge-work-plugins` `cda82fc853026cda5cfac488ea6d931cf5c89859`).',
    ),
  );
  assert.equal(run('--stamp').status, 0);
});
