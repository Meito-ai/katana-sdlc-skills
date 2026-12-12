import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT, discoverSkills, sectionOf } from '../helpers/skills.js';

const read = (file) => readFileSync(join(REPO_ROOT, file), 'utf8');
const README = read('README.md');
const SKILLS = discoverSkills();

describe('README structural integrity', () => {
  test('each published skill has one catalog link and the correct SDLC role', () => {
    for (const { relPath, name } of SKILLS) {
      const link = `[\`${name}\`](./src/skills/${relPath})`;
      assert.equal(README.split(link).length - 1, 1, `${name} needs one catalog link`);
      const [category, kind] = relPath.split('/');
      if (category !== 'sdlc') continue;
      const role = { flows: 'Flow', atomic: 'Atomic', adapters: 'Adapter', utilities: 'Utility' }[kind];
      const line = README.split('\n').find((line) => line.includes(link));
      assert.ok(line.includes(role), `${name} must be classified as ${role}`);
    }
  });

  test('each atomic reference lists all declared input and output names and a success result', () => {
    const guide = read('docs/atomic-skills.md');
    for (const { relPath, name, dir } of SKILLS.filter((s) => s.relPath.startsWith('sdlc/atomic/'))) {
      const skill = readFileSync(join(dir, 'SKILL.md'), 'utf8');
      const link = `[\`${name}\`](../src/skills/${relPath})`;
      const section = guide.split(link)[1]?.split('\n## ')[0];
      assert.ok(section, `Missing contract for ${name}`);
      for (const title of ['Inputs', 'Outputs']) {
        for (const [, port] of sectionOf(skill, title).matchAll(/^- \*\*(`[^`]+`)\*\*/gm)) {
          assert.ok(section.includes(port), `${name} contract omits ${port} from ${title}`);
        }
      }
      assert.match(section, /`done(?:`|:)/, `${name} contract omits the success result`);
    }
  });

  test('leaks no consuming team name or internal tracker keys', () => {
    const prose = README.replaceAll('Meito-ai/katana-sdlc-skills', '');
    for (const leak of [/meito/i, /\bMEI-\d+/]) {
      assert.doesNotMatch(prose, leak);
    }
  });

  test('MEI-283 AC10: README names vladikk/modularity as an optional coupling review', () => {
    const text = README.replace(/\s+/g, ' ');
    assert.match(text, /vladikk\/modularity/, 'README must name vladikk/modularity');
    assert.match(
      text,
      /optional[^.]*coupling[^.]*vladikk\/modularity|vladikk\/modularity[^.]*optional[^.]*coupling/i,
      'README must describe vladikk/modularity as an optional coupling review',
    );
  });
});
