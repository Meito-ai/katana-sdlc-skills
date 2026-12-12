import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT, discoverSkills, skillMarkdownFiles } from '../helpers/skills.js';

const SKILLS = discoverSkills();

/** Every file under `dir` recursively, skipping node_modules. */
function filesUnder(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !String(entry.parentPath ?? entry.path).includes('node_modules'))
    .map((entry) => {
      const fullPath = join(entry.parentPath ?? entry.path, entry.name);
      return { path: fullPath.replace(`${REPO_ROOT}`, ''), text: readFileSync(fullPath, 'utf8') };
    });
}

// Built from parts so this spec does not contain the retired strings itself.
const RETIRED_LABELS = [
  { label: `needs-${'design'}`, pattern: new RegExp(`needs-${'design'}`, 'i'), checkTests: true },
  { label: `needs-${'triage'}`, pattern: new RegExp(`needs-${'triage'}`, 'i'), checkTests: false },
  { label: `ready-for-${'human'}`, pattern: new RegExp(`ready-for-${'human'}`, 'i'), checkTests: false },
];

describe('skill vocabulary and retired-label bans', () => {
  test('names backlog items epic, issue or task, never story', () => {
    const offenders = SKILLS.flatMap(({ relPath, dir }) =>
      skillMarkdownFiles(dir).flatMap(({ file, text }) =>
        text
          .split('\n')
          .map((line, index) => ({ line, number: index + 1 }))
          .filter(({ line }) => /\bstor(y|ies)\b/i.test(line))
          .map(({ number }) => `${relPath}/${file}:${number}`),
      ),
    );
    assert.deepEqual(offenders, []);
  });

  for (const { label, pattern, checkTests } of RETIRED_LABELS) {
    test(`no published skill or README names retired label ${label}`, () => {
      const files = [
        ...filesUnder(join(REPO_ROOT, 'src')),
        ...(checkTests ? filesUnder(join(REPO_ROOT, 'test')) : []),
        { path: 'README.md', text: readFileSync(join(REPO_ROOT, 'README.md'), 'utf8') },
      ];
      const offenders = files.filter(({ text }) => pattern.test(text)).map(({ path }) => path);
      assert.deepEqual(offenders, []);
    });
  }

  test('MEI-283 AC8: no published skill references or copies CC BY-NC-SA vladikk/modularity', () => {
    const offenders = filesUnder(join(REPO_ROOT, 'src'))
      .filter(({ text }) => /vladikk\/modularity|CC BY-NC-SA/i.test(text))
      .map(({ path }) => path);
    assert.deepEqual(offenders, []);
  });
});
