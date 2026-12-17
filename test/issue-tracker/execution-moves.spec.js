import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

const TRACKER = join(SKILLS_ROOT, 'sdlc/adapters/issue-tracker');
const read = (...parts) => readFileSync(join(...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const moveSection = (markdown) => /^#{2,3} 12\. Move an item\n([\s\S]*?)(?=^#{1,3} |(?![\s\S]))/m.exec(markdown)?.[1] ?? '';

const contract = read(TRACKER, 'SKILL.md');
const custom = read(TRACKER, 'custom.md');
const adapters = readdirSync(join(TRACKER, 'trackers'))
  .filter((file) => file.endsWith('.md'))
  .sort()
  .map((file) => ({ name: file.replace(/\.md$/, ''), text: read(TRACKER, 'trackers', file) }));

describe('MEI-331 issue-tracker execution states, label preservation and verified moves (AC1, AC7, AC8, AC11)', () => {
  test('AC1: Tracker lines document in-progress and in-review alongside the six workflow states', () => {
    const lines = flat(sectionOf(contract, 'Tracker lines') ?? '');
    for (const state of ['needs-info', 'needs-spec', 'needs-tech-design', 'needs-ui-design', 'ready', 'in-progress', 'in-review', 'wontfix']) {
      assert.match(lines, new RegExp(`\`${state}\``), `Tracker lines must name ${state}`);
    }
  });

  test('AC7, AC11: Move an item preserves non-workflow labels, uses conditional writes where supported, and verifies by read-back', () => {
    const move = flat(moveSection(contract));
    assert.match(move, /preserv(?:e|es) all labels/i);
    assert.match(move, /`ready-for-agent`/);
    assert.match(move, /scoped workflow labels/i);
    assert.match(move, /conditional write/i);
    assert.match(move, /read(?:s|ing)?[^.]*back/i);
    assert.match(move, /conflict/i);

    const verified = flat(sectionOf(contract, 'Verified writes') ?? '');
    assert.match(verified, /\*\*Move an item\*\*/);
  });

  for (const { name, text } of adapters) {
    test(`AC7, AC11: ${name} adapter Move an item preserves labels and verifies via read-back (reporting conflicts)`, () => {
      const move = flat(moveSection(text));
      assert.match(move, /read(?:s|ing)?[^.]*back/i, `${name}: must read back after Move`);
      assert.match(move, /conflict/i, `${name}: must report observed conflicts`);
      assert.match(move, /label/i, `${name}: must state label preservation / scoped workflow label handling`);
    });
  }

  test('AC7, AC11: GitLab adapter replaces only same-scope workflow labels while preserving ready-for-agent', () => {
    const gitlab = flat(moveSection(adapters.find(({ name }) => name === 'gitlab').text));
    assert.match(gitlab, /other labels in scope/i);
    assert.match(gitlab, /`ready-for-agent`/);
  });

  test('AC11: custom adapter template documents conditional writes and read-back verification for Move an item', () => {
    const text = flat(custom);
    assert.match(text, /conditional/i);
    assert.match(text, /read(?:s|ing)?[^.]*back/i);
    assert.match(text, /conflict/i);
  });
});
