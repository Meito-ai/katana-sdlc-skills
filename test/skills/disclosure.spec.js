import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, test } from 'node:test';

// MEI-231: every skill keeps what only some runs reach in sibling files, each reached by a pointer from its
// SKILL.md, so every body fits the word budget. flow-conventions.spec.js holds the flows to the same rule, so
// they are left out here.

const SKILLS = new URL('../../src/skills/', import.meta.url);

/** Every directory under src/skills holding a SKILL.md, as a path relative to it. */
function skillDirs(dir = '') {
  return readdirSync(new URL(dir || '.', SKILLS)).flatMap((entry) => {
    if (!statSync(new URL(`${dir}${entry}`, SKILLS)).isDirectory()) return [];
    const path = `${dir}${entry}/`;
    return existsSync(new URL(`${path}SKILL.md`, SKILLS)) ? [path.slice(0, -1)] : skillDirs(path);
  });
}

const read = (path) => readFileSync(new URL(path, SKILLS), 'utf8');
const body = (markdown) => markdown.replace(/^---\r?\n[\s\S]*?\r?\n---/, '');
const words = (text) => text.split(/\s+/).filter(Boolean).length;
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The Markdown files directly beside a skill's SKILL.md, licences aside. */
const siblings = (path) =>
  readdirSync(new URL(`${path}/`, SKILLS)).filter((file) => file.endsWith('.md') && file !== 'SKILL.md');

/** The flows, which flow-conventions.spec.js checks. */
const FLOW = (path) => path.startsWith('sdlc/flows/') || path === 'setup-katana-skills';

describe('every skill that is not a flow', () => {
  for (const path of skillDirs().filter((path) => !FLOW(path))) {
    const skill = read(`${path}/SKILL.md`);

    test(`${path}'s body fits the 1,500-word budget (AC2)`, () => {
      const count = words(body(skill));
      assert.ok(count <= 1500, `${path}/SKILL.md body is ${count} words`);
    });

    test(`${path} points to each sibling file it keeps (AC1)`, () => {
      for (const file of siblings(path)) {
        assert.match(skill, new RegExp(`\\]\\((?:\\./)?${escape(file)}(?:#[^)]*)?\\)`), `${path} never points to ${file}`);
      }
    });
  }
});
