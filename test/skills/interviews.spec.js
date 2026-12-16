import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { discoverSkills } from '../helpers/skills.js';

const SKILLS = discoverSkills();
const dirOf = (name) => {
  const skill = SKILLS.find((s) => s.name === name);
  assert.ok(skill, `missing skill ${name}`);
  return skill.dir;
};
const read = (name, file = 'SKILL.md') => readFileSync(join(dirOf(name), file), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

describe('MEI-311: one interview format and revision-bound approvals', () => {
  test('no skill asks in a round format other than the shared interview guide', () => {
    for (const { relPath, dir } of SKILLS) {
      for (const file of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
        const text = readFileSync(join(dir, file), 'utf8');
        assert.doesNotMatch(text, /grilling's round format/, `${relPath}/${file} still points at grilling's round format`);
      }
    }
  });

  test('build-up-spec publishes only after explicit design-revision and publication approvals', () => {
    const step8 = flat(read('build-up-spec'));
    assert.match(step8, /ask `Approve publication\?`/);
    assert.match(step8, /Write\*\* only when `decisions` holds `Approve publication\? -> yes`/);
    assert.match(step8, /`Approve design revision r<n>\? -> yes` for the latest revision shown/);
    const deferred = flat(read('build-up-spec', 'deferred.md'));
    assert.match(deferred, /Number each draft shown `r1`, `r2`/);
    assert.match(deferred, /list what changed since the last one shown/);
    assert.match(deferred, /An answer to any other question, `Yes to all` included, approves nothing/);
    assert.match(deferred, /A material edit makes the next revision and voids the earlier approval, keeping unrelated answers settled/);
  });

  test('build-up-spec edits reopen a technical choice under a new number', () => {
    const edits = flat(read('build-up-spec', 'edits.md'));
    assert.match(edits, /new `Q` number marked `\(supersedes Q<n>\)`/);
    assert.match(edits, /a material edit voids the earlier yes/);
  });

  test('tech-design asks design and publication approvals as separate questions for the latest revision', () => {
    const text = flat(read('tech-design'));
    assert.match(text, /Ask `Approve design revision r<n>\?` \(latest revision\) and `Approve publication\?` as separate questions/);
    assert.match(text, /make the next revision and void both approvals/);
    assert.match(text, /Publish only when `decisions` holds a yes from the Engineer or delegate to both, for the latest revision/);
  });

  test('the implement-issue design gate binds approval to the latest revision', () => {
    const gate = flat(read('implement-issue', 'design-gate.md'));
    assert.match(gate, /Number each draft shown \(`r1`, `r2`, …\)/);
    assert.match(gate, /`Approve design revision r<n>\?` for the latest, recorded in `decisions`/);
  });

  test('the shared guide keeps approvals out of "Yes to all" and other answers', () => {
    const guide = flat(read('build-up-spec', 'interview.md'));
    assert.match(guide, /`Yes to all` accepts the round's recommendations except approvals/);
    assert.match(guide, /An approval is its own yes\/no question/);
    assert.match(guide, /Only an explicit yes to that number approves/);
    assert.match(guide, /Record design approval before publication/);
    assert.match(guide, /a changed decision takes a new title and number ending `\(supersedes Q<n>\)`, and both answers stay/);
  });
});
