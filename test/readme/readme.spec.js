import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT, discoverSkills } from '../helpers/skills.js';

const read = (file) => readFileSync(join(REPO_ROOT, file), 'utf8');
const README = read('README.md');
const SKILLS = discoverSkills();

describe('README structural integrity', () => {
  test('each published skill has one catalog link in README.md', () => {
    for (const { relPath, name } of SKILLS) {
      const link = `[\`${name}\`](./src/skills/${relPath})`;
      assert.equal(README.split(link).length - 1, 1, `${name} needs one catalog link`);
    }
  });

  test('leaks no consuming team name or internal tracker keys', () => {
    const prose = README.replaceAll('Meito-ai/katana-sdlc-skills', '');
    for (const leak of [/meito/i, /\bMEI-\d+/]) {
      assert.doesNotMatch(prose, leak);
    }
  });
});
