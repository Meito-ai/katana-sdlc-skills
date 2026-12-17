import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

const SETUP = join(SKILLS_ROOT, 'setup-katana-skills');
const read = (...parts) => readFileSync(join(...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const trackerMd = read(SETUP, 'tracker.md');
const reconfigure = read(SETUP, 'reconfigure.md');
const statesQuestion = flat(/^- \*\*States\*\*[\s\S]*?(?=^- \*\*)/m.exec(trackerMd)?.[0] ?? '');

describe('MEI-331 setup-katana-skills independent execution state mappings (AC1, AC2)', () => {
  test('AC1: fresh setup and reconfiguration offer in-progress and in-review independently under States:', () => {
    assert.match(statesQuestion, /`in-progress`/);
    assert.match(statesQuestion, /`in-review`/);
    assert.match(statesQuestion, /independent/i);
    assert.match(statesQuestion, /native automation|leave either unmapped/i);
    const actions = flat(sectionOf(reconfigure, 'Actions') ?? '');
    assert.match(actions, /\*\*Edit mappings\*\*[^.]*States question of \[tracker\.md\]\(tracker\.md\)/);
  });

  test('AC1, AC2: execution mappings do not require ready and leave labels unchanged; removing or States: none disables them', () => {
    assert.match(statesQuestion, /`in-progress` and `in-review`[^.]*independent/i);
    assert.match(statesQuestion, /no moves at all[^.]*`States: none`|`States: none`[^.]*no moves/i);
  });
});
