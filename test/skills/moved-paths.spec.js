import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, test } from 'node:test';
import { withSiblings } from '../helpers/skill-text.js';

const SKILLS = new URL('../../src/skills/', import.meta.url);
const setup = withSiblings('setup-katana-skills');

/** `old -> new` pairs from the "Moved paths" table. */
const oldToNewPaths = [...setup.matchAll(/^\| `(sdlc\/[^`]+)` \| `(sdlc\/[^`]+)` \|$/gm)].map(([, from, to]) => ({ from, to }));

describe('setup-katana-skills moved paths', () => {
  test('maps every old area path to a skill that exists under sdlc/flows or sdlc/atomic', () => {
    assert.ok(oldToNewPaths.length > 0);
    for (const { from, to } of oldToNewPaths) {
      assert.match(from, /^sdlc\/(branch-management|code-review|feature-management|implementation)\//);
      const name = from.split('/').pop();
      assert.match(to, new RegExp(`^sdlc/(flows|atomic)/${name}$`));
      assert.ok(existsSync(new URL(`${to}/SKILL.md`, SKILLS)), `${to} does not exist`);
      assert.ok(!existsSync(new URL(from, SKILLS)), `${from} still exists`);
    }
  });

  test('every skill under sdlc/flows is in the skill table at its new path', () => {
    for (const name of readdirSync(new URL('sdlc/flows/', SKILLS))) {
      assert.match(setup, new RegExp(`\\| \`${name}\` \\| \`sdlc/flows/${name}\``));
    }
  });

  test('rewrites old entries to the new path, and names each one in the preview before writing', () => {
    const text = setup.replace(/\s+/g, ' ');
    assert.match(text, /Rewrite each entry at an old path/);
    assert.match(text, /`<old path>` -> `<new path>`/);
    assert.match(text, /before anything is written/);
  });
});

/**
 * The release notes: the pending changesets and, once `changeset version` has consumed them (the
 * Version Packages PR and every commit after the release), `CHANGELOG.md`.
 */
function releaseNotes() {
  const dir = new URL('../../.changeset/', import.meta.url);
  const pending = readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .map((f) => readFileSync(new URL(f, dir), 'utf8'));
  return [...pending, readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8')];
}

describe('the release that moves the skills', () => {
  test('its release notes carry a table mapping each old path to its new one', () => {
    const notes = releaseNotes().find((t) => t.includes('sdlc/branch-management/'));
    assert.ok(notes, 'neither a changeset nor CHANGELOG.md carries the old-to-new path table');
    for (const { from, to } of oldToNewPaths) {
      assert.match(notes, new RegExp(`\\| \`${from}\` \\| \`${to}\` \\|`));
    }
  });
});
