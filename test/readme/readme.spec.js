import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { CONTRACTS_END, CONTRACTS_START } from '../../scripts/sync-readme.js';
import { REPO_ROOT, discoverSkills, frontmatterOf, parseUpstreamSkillSelections } from '../helpers/skills.js';

// Structural README invariants only (one entry per skill, credits, upstream dependencies,
// contract table structure, and no consumer/tracker-key leaks). Prose can be freely reworded.
// Entry placement, stamps, and SDLC flow diagram coverage are checked by `npm run readme:check`.

const README = readFileSync(join(REPO_ROOT, 'README.md'), 'utf8');
const SKILLS = discoverSkills();
const flat = (text) => text.replace(/\s+/g, ' ');

/** A skill's README entry: from its linked name to the end of its list item or table row. */
function entryOf(relPath, name) {
  const link = `[\`${name}\`](./src/skills/${relPath})`;
  const at = README.indexOf(link);
  assert.ok(at >= 0, `README.md has no entry for ${name} at ./src/skills/${relPath}`);
  return flat(README.slice(at).match(/^[\s\S]*?(?=\n- \*\*\[|\n\n|\n<!--|\n\||$)/)[0]);
}

describe('README structural integrity', () => {
  test('describes every published skill in exactly one place', () => {
    assert.doesNotMatch(README, /skills-table/, 'the legacy Skills table marker is gone');
    assert.doesNotMatch(README, /^## Skills$/m);
    for (const { relPath, name } of SKILLS) {
      const links = README.split(`](./src/skills/${relPath})`).length - 1;
      assert.equal(links, 1, `${name} is linked ${links} times; expected exactly 1 entry`);
    }
  });

  test('contract table sits between markers with the expected columns and a done result per row', () => {
    const start = README.indexOf(CONTRACTS_START);
    const end = README.indexOf(CONTRACTS_END);
    assert.ok(start >= 0 && end > start, 'README.md lacks atomic contract table markers');
    const table = README.slice(start, end).split('\n').filter((line) => line.startsWith('|'));
    assert.equal(table[0], '| Skill | Inputs | Outputs | Results | Needs, installs and credit |');
    for (const row of table.slice(2)) {
      assert.match(row, /`done/, `a contract row names no done result: ${row}`);
    }
  });

  test('credits the upstream project each adapted skill comes from', () => {
    for (const { relPath, name, dir } of SKILLS) {
      const fm = frontmatterOf(readFileSync(join(dir, 'SKILL.md'), 'utf8'));
      const adapted = /^\s*adapted-from:\s*"(.*)"$/m.exec(fm)?.[1];
      if (!adapted) continue;
      const entry = entryOf(relPath, name);
      for (const [, owner, repo] of adapted.matchAll(/github\.com\/([\w-]+)\/([\w.-]+)/g)) {
        const credited = entry.includes(`${owner}/${repo}`) || (owner === 'anthropics' && entry.includes('Anthropic'));
        assert.ok(credited, `${name}'s README entry does not credit ${owner}/${repo}`);
      }
    }
  });

  test('names the upstream repo and skills each skill apm.yml installs', () => {
    for (const { relPath, name, dir } of SKILLS) {
      const apmPath = join(dir, 'apm.yml');
      if (!existsSync(apmPath)) continue;
      const deps = readFileSync(apmPath, 'utf8').split(/^dependencies:/m)[1] ?? '';
      const entry = entryOf(relPath, name);
      for (const [repo, paths] of parseUpstreamSkillSelections(deps)) {
        assert.ok(entry.includes(repo), `${name}'s README entry does not name ${repo}`);
        for (const path of paths) {
          const skill = path.split('/').pop();
          assert.ok(entry.includes(`\`${skill}\``), `${name}'s README entry does not name upstream skill ${skill}`);
        }
      }
    }
  });

  test('leaks no consuming team name or internal tracker keys', () => {
    const prose = README.replaceAll('Meito-ai/katana-sdlc-skills', '');
    for (const leak of [/meito/i, /\bMEI-\d+/]) {
      assert.doesNotMatch(prose, leak);
    }
  });
});
