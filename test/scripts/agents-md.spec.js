import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT } from '../helpers/skills.js';

const AGENTS = readFileSync(join(REPO_ROOT, 'AGENTS.md'), 'utf8');
const CONTRIBUTING = join(REPO_ROOT, 'docs/contributing');
const references = readdirSync(CONTRIBUTING).filter((f) => f.endsWith('.md'));
const words = (t) => t.split(/\s+/).filter(Boolean).length;
const SESSION_BASELINE = 6426;

describe('MEI-311: AGENTS.md keeps the core and points at focused references', () => {
  test('AGENTS.md is far below the 6,426-word session baseline', () => {
    const count = words(AGENTS);
    assert.ok(count < SESSION_BASELINE / 3, `AGENTS.md is ${count} words; keep it under ${Math.floor(SESSION_BASELINE / 3)}`);
  });

  test('worktree isolation, navigation, commands and mandatory gates stay in AGENTS.md', () => {
    for (const heading of [
      '## Agent scope: stay in your worktree',
      '## Repository map',
      '## Essential commands',
      '## Mandatory gates',
      '## References',
    ]) {
      assert.ok(AGENTS.includes(heading), `AGENTS.md lacks ${heading}`);
    }
  });

  test('every reference is linked from AGENTS.md with the task that triggers it, and opens with that trigger', () => {
    assert.ok(references.length >= 5, 'docs/contributing holds the moved references');
    for (const file of references) {
      const row = AGENTS.split('\n').find((l) => l.startsWith('|') && l.includes(`(docs/contributing/${file})`));
      assert.ok(row, `AGENTS.md does not link docs/contributing/${file}`);
      assert.match(row, /^\| \[[^\]]+\]\([^)]+\) \| \S.+ \|$/, `${file}: the References row names no trigger`);
      const text = readFileSync(join(CONTRIBUTING, file), 'utf8');
      assert.match(text.split('\n').slice(0, 4).join(' '), /Read this (before|when)/, `${file} does not open with its trigger`);
    }
  });

  test('each moved rule is still reachable from one reference', () => {
    const all = references.map((f) => readFileSync(join(CONTRIBUTING, f), 'utf8')).join('\n');
    for (const heading of [
      '## Requires apm 0.39.x',
      '## Upstream dependencies — load-bearing',
      '## Why seven skills carry a copy of `interview.md`',
      '## How consumers install this repo',
      '## Note on duplicate skills',
      '## Layout',
      '## Scripts shipped inside a skill',
      '## Why the spec flows carry a copy of `moves.md`',
      '## Adding a skill',
      '### Headless contract (`sdlc/atomic/`)',
      '### Invocation policy (`disable-model-invocation`)',
      '## Flow skills',
      '## Behavioral evals (`npm run eval`)',
      '### Pre-PR verification gate and PR evidence',
      '## Keeping the README in step',
      '### README entries',
      '## Writing a changeset',
      '## Releasing',
    ]) {
      assert.ok(all.includes(`\n${heading}\n`), `no reference holds "${heading}"`);
    }
  });

  test('relative links in AGENTS.md and the references resolve', () => {
    const files = [join(REPO_ROOT, 'AGENTS.md'), ...references.map((f) => join(CONTRIBUTING, f))];
    for (const file of files) {
      const prose = readFileSync(file, 'utf8').replace(/``[\s\S]*?``/g, '').replace(/`[^`]*`/g, '');
      for (const [, target] of prose.matchAll(/\]\(((?!https?:|#)[^)#\s]+)(?:#[^)]*)?\)/g)) {
        assert.ok(existsSync(join(dirname(file), target)), `${file}: broken link ${target}`);
      }
    }
  });
});
