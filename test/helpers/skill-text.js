import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const SKILLS = new URL('../../src/skills/', import.meta.url);

/** Whether `src/skills/<path>` exists. */
export const exists = (path) => existsSync(new URL(path, SKILLS));

/** The raw text of `src/skills/<path>`. */
export const read = (path) => readFileSync(new URL(path, SKILLS), 'utf8');

/**
 * A skill's SKILL.md followed by the Markdown files beside it, raw: the whole text an agent can reach,
 * for a check on what the skill says wherever it says it (MEI-230 moved branch-only material into
 * sibling files).
 */
export const withSiblings = (path) =>
  [
    read(`${path}/SKILL.md`),
    ...readdirSync(new URL(`${path}/`, SKILLS))
      .filter((file) => file.endsWith('.md') && file !== 'SKILL.md')
      .sort()
      .map((file) => read(`${path}/${file}`)),
  ].join('\n\n');

/**
 * A skill's SKILL.md, whitespace collapsed, with `section(title)`: the `## <title>` or `### <title>`
 * section up to the next heading of level 2 or 3. `title` may start a longer heading, and a step number
 * before it (`### 6. Ground`) is skipped.
 */
export function skill(path) {
  const raw = read(`${path}/SKILL.md`);
  const text = raw.replace(/\s+/g, ' ');
  const lines = raw.split('\n');
  // A heading inside a fenced block is part of an example, not a section of the skill.
  let fenced = false;
  const headings = lines.map((line) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    return !fenced && /^#{2,3} /.test(line);
  });
  const section = (title) => {
    const pattern = new RegExp(`^#{2,3} (?:\\d+\\. )?${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
    const start = lines.findIndex((line, index) => headings[index] && pattern.test(line));
    assert.notEqual(start, -1, `${path} has no section "${title}"`);
    const end = headings.findIndex((heading, index) => heading && index > start);
    return lines.slice(start, end === -1 ? undefined : end).join(' ').replace(/\s+/g, ' ');
  };
  return { raw, text, section };
}
