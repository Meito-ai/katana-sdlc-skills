import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT } from '../helpers/skills.js';

const DRAFT_SPEC = join(REPO_ROOT, 'src/skills/sdlc/atomic/draft-spec');
const flat = (t) => t.replace(/\s+/g, ' ');
const ears = flat(readFileSync(join(DRAFT_SPEC, 'ears.md'), 'utf8'));
const skill = flat(readFileSync(join(DRAFT_SPEC, 'SKILL.md'), 'utf8'));

describe('MEI-311: draft-spec walks recovery and re-entry before design', () => {
  test('each wait, timeout, retry limit, failure, interruption or handoff names who continues and what carries over', () => {
    assert.match(ears, /\*\*Every stop names its way back\*\*/);
    assert.match(ears, /wait, timeout, retry limit, failure, interruption or handoff/);
    assert.match(ears, /who can continue, what they do, where they re-enter, and which work or budget carries over/);
    assert.match(ears, /`\(terminal\)`/);
  });

  test('four probes, three kinds of restart, and recovery without the original caller', () => {
    for (const probe of [
      'a later request after success',
      'a changed external state',
      'a missing or interrupted session',
      'an exhausted budget',
    ]) {
      assert.ok(ears.includes(probe), `ears.md lacks the probe "${probe}"`);
    }
    assert.match(ears, /an automatic retry, a resumed run and a fresh request apart, each with its own criterion or placeholder/);
    assert.match(ears, /a changed external state \(someone else's commit or edit: checks and evidence from before it are rerun\)/);
    assert.match(ears, /without the original caller or its local state/);
    assert.match(ears, /keeps other contributors' work/);
  });

  test('an unsettled path is a placeholder with a recommendation, never silently dropped', () => {
    assert.match(ears, /`\[add <path> recovery\]`/);
    assert.match(ears, /or name it under `## Out of scope` with its reason/);
    assert.match(skill, /recovery walk/);
  });
});
