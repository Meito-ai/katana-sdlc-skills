import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { skillHash } from '../../scripts/sync-readme.js';

const SKILL_MD = (description) => `---\nname: wsjf\ndescription: "${description}"\n---\n\n# WSJF\n\nBody.\n`;
const ATOMIC_SKILL_MD = ({
  description = 'Scores work.',
  inputs = '- **`targets`** (required): targets file.',
  outputs = '- **`output`** (required): scores file.',
  results = '- `done`: `done: <output>`.\n- `decision needed`: none.\n- `blocked`: `blocked: missing <input>`.',
  steps = 'Run the script.',
} = {}) =>
  [
    '---',
    'name: wsjf',
    `description: "${description}"`,
    '---',
    '',
    '# WSJF',
    '',
    'Intro prose.',
    '',
    '## Inputs',
    '',
    inputs,
    '',
    '## Outputs',
    '',
    outputs,
    '',
    '## Results',
    '',
    results,
    '',
    '## Steps',
    '',
    steps,
    '',
  ].join('\n');
const APM_YML = (version, ref) =>
  `# A comment\nname: thing\nversion: ${version}\ndependencies:\n  apm:\n    - git: owner/repo\n      ref: "${ref}"  # why\n`;

const WSJF = 'src/skills/sdlc/atomic/wsjf';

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
      base
    );
  });

  test('a skill without an apm.yml hashes its description alone', () => {
    assert.match(skillHash(SKILL_MD('Scores work.'), null), /^[0-9a-f]{12}$/);
  });

  test('changes when declared Inputs, Outputs, or Results change without a description edit', () => {
    const base = skillHash(ATOMIC_SKILL_MD(), null);
    assert.notEqual(
      skillHash(ATOMIC_SKILL_MD({ inputs: '- **`targets`** (required): targets file.\n- `extra` (optional): extra.' }), null),
      base,
    );
    assert.notEqual(
      skillHash(ATOMIC_SKILL_MD({ outputs: '- **`output`** (required): scores file.\n- `report` (optional): report.' }), null),
      base,
    );
    assert.notEqual(
      skillHash(ATOMIC_SKILL_MD({ results: '- `done`: `done: <output>`.\n- `decision needed`: none.\n- `blocked`: `blocked: bad input`.' }), null),
      base,
    );
  });

  test('ignores prose edits outside Inputs, Outputs, and Results, and headings inside fenced code blocks', () => {
    const base = skillHash(ATOMIC_SKILL_MD(), null);
    assert.equal(skillHash(ATOMIC_SKILL_MD({ steps: 'Run the script carefully.' }), null), base);
    const example = '~~~markdown\n## Inputs\nExample only\n~~~';
    assert.equal(skillHash(ATOMIC_SKILL_MD().replace('Intro prose.', example), null), base);
    assert.equal(
      skillHash(
        ATOMIC_SKILL_MD({ steps: '```markdown\n## Inputs\n- `fake` (optional): example\n```' }),
        null,
      ),
      base,
    );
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
  mkdirSync(join(cwd, 'docs'));
  write(WSJF + '/SKILL.md', ATOMIC_SKILL_MD());
  write('README.md', [
    '# Example',
    '<!-- catalog:start -->',
    '- **[`wsjf`](./src/skills/sdlc/atomic/wsjf)** Atomic · Ranks work.',
    '<!-- catalog:end -->',
  ].join('\n'));
  write('docs/atomic-skills.md', [
    '<!-- atomic-contracts:start -->',
    '## [`wsjf`](../src/skills/sdlc/atomic/wsjf)',
    'Read `targets` and return `done: <output>` with `output`.',
    '<!-- atomic-contracts:end -->',
  ].join('\n'));
  return { cwd, read, write, run };
}

describe('catalog and contract guide', () => {
  test('stamps both entries explicitly and detects a changed contract in each file', (t) => {
    const { read, write, run } = fixture(t);
    assert.match(run().stderr, /no stamp/);
    assert.equal(run('--stamp').status, 0);
    assert.equal(run().status, 0);
    const readme = read('README.md');
    const guide = read('docs/atomic-skills.md');
    assert.match(guide, /^## \[`wsjf`\]\([^)]+\)\n<!-- stamp: [0-9a-f]+ -->$/m);
    assert.equal(run('--stamp').status, 0);
    assert.equal(read('docs/atomic-skills.md'), guide);
    assert.equal(read('README.md'), readme);
    write(WSJF + '/SKILL.md', ATOMIC_SKILL_MD({ inputs: '- **`targets`** (required): ranked JSON.' }));
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /README.md.*wsjf.*stale/);
    assert.match(result.stderr, /docs\/atomic-skills.md.*wsjf.*stale/);
    assert.equal(read('docs/atomic-skills.md'), guide);
    assert.equal(read('README.md'), readme);
  });
});

test('flags missing, duplicate and mismatched entries in the right document', (t) => {
  const { read, write, run } = fixture(t);
  const item = read('README.md').split('\n')[2];
  write('README.md', read('README.md').replace(item, [item, item, item.replace('`wsjf`', '`wrong`')].join('\n')));
  write('docs/atomic-skills.md', read('docs/atomic-skills.md').replaceAll('wsjf', 'gone'));
  const result = run('--stamp');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /README.md.*wsjf.*duplicate/);
  assert.match(result.stderr, /README.md.*wrong/);
  assert.match(result.stderr, /docs\/atomic-skills.md.*wsjf.*missing/);
  assert.match(result.stderr, /docs\/atomic-skills.md.*gone/);
});

test('reviewing a stamp cannot hide missing credits or outdated upstream requirements', (t) => {
  const { write, read, run } = fixture(t);
  write(WSJF + '/SKILL.md', ATOMIC_SKILL_MD().replace('name: wsjf', [
    'name: wsjf',
    'metadata:',
    '  adapted-from: "https://github.com/example/tools/tree/main/scorer"',
    '  adapted-license: "MIT, Example"',
  ].join('\n')));
  write(WSJF + '/apm.yml', APM_YML('0.2.3', '^1.3.2') + '      skills:\n        - data/scorer\n');
  const guide = read('docs/atomic-skills.md');
  write('docs/atomic-skills.md', guide.replace('Read', 'Uses `owner/repo` `^1.2.0`. Read'));
  const result = run('--stamp');
  assert.equal(result.status, 1);
  for (const token of ['example/tools', 'MIT', '^1.3.2', 'scorer']) {
    assert.ok(result.stderr.includes(token), result.stderr);
  }
  write('docs/atomic-skills.md', guide.replace('Read', 'Adapted from example/tools (MIT). Uses `owner/repo` `^1.3.2` `scorer`. Read'));
  assert.equal(run('--stamp').status, 0);
  assert.equal(run().status, 0);
});

test('rejects a second catalog even if the first one is still in sync', (t) => {
  const { write, read, run } = fixture(t);
  assert.equal(run('--stamp').status, 0);
  write('README.md', read('README.md').repeat(2));
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /README.md.*catalog:start/);
});

test('each catalog entry names its own sibling requirements', (t) => {
  const { cwd, write, read, run } = fixture(t);
  const flow = 'src/skills/sdlc/flows/intake';
  const adapter = 'src/skills/sdlc/adapters/issue-tracker';
  mkdirSync(join(cwd, flow), { recursive: true });
  mkdirSync(join(cwd, adapter), { recursive: true });
  write(flow + '/SKILL.md', '# Intake\n\n## Requirements\n\n- **`issue-tracker`**\n');
  write(adapter + '/SKILL.md', '# Issue tracker\n');
  const catalog = read('README.md').replace('<!-- catalog:start -->', [
    '<!-- catalog:start -->',
    '- **[`intake`](./src/skills/sdlc/flows/intake)** Flow · Routes requests.',
    '- **[`issue-tracker`](./src/skills/sdlc/adapters/issue-tracker)** Adapter · Reads tracker items.',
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
  write(WSJF + '/SKILL.md', ATOMIC_SKILL_MD().replace('name: wsjf', [
    'name: wsjf',
    'metadata:',
    '  adapted-from: "https://github.com/mattpocock/skills; https://github.com/anthropics/claude-code-security-review"',
    '  adapted-license: "MIT, Matt Pocock; MIT, Anthropic"',
  ].join('\n')));
  const guide = read('docs/atomic-skills.md').replace('Read',
    'Adapted from `mattpocock/skills` (MIT) and `anthropics/claude-code-security-review`. Read');
  write('docs/atomic-skills.md', guide);
  const result = run('--stamp');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /wsjf.*anthropics\/claude-code-security-review.*MIT/);
  write('docs/atomic-skills.md', guide.replace('review`.', 'review` (MIT).'));
  assert.equal(run('--stamp').status, 0);
});
