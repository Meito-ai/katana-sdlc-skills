import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { discoverSkills, frontmatterOf } from '../helpers/skills.js';

// Intentionally duplicated files that must stay byte-identical across whichever skills ship a copy.
// Discovered dynamically so adding, moving, or merging skills requires no allowlist updates.
const COPIED_FILES = [
  'interview.md',
  'scripts/inventory.mjs',
  'lifecycle.md',
  'moves.md',
  'pack-contract.md',
  'restate.md',
  'scripts/check-pack-index.mjs',
  'significance.md',
];

const SKILLS = discoverSkills();

function assertByteIdentical(holders, relFile) {
  if (holders.length < 2) return;
  const baseline = readFileSync(join(holders[0].dir, relFile), 'utf8');
  for (const other of holders.slice(1)) {
    assert.equal(
      readFileSync(join(other.dir, relFile), 'utf8'),
      baseline,
      `${other.relPath}/${relFile} has drifted from ${holders[0].relPath}/${relFile}`,
    );
  }
}

describe('byte-equality of intentionally copied files', () => {
  for (const relFile of COPIED_FILES) {
    test(`all copies of ${relFile} are byte-identical`, () => {
      const holders = SKILLS.filter(({ dir }) => existsSync(join(dir, relFile)));
      assertByteIdentical(holders, relFile);
    });
  }

  test('skills sharing interview.md keep identical LICENSE-mattpocock-skills files', () => {
    const holders = SKILLS.filter(({ dir }) => existsSync(join(dir, 'interview.md')));
    assertByteIdentical(holders, 'LICENSE-mattpocock-skills');
  });
});

/** Audits one skill's upstream license metadata and LICENSE-* files. */
export function auditSkillLicenses(skillDir, skillMd) {
  const fm = frontmatterOf(skillMd);
  const problems = [];

  const hasAdaptedFrom = /^\s*adapted-from:/m.test(fm);
  const hasAdaptedLicense = /^\s*adapted-license:/m.test(fm);
  if (hasAdaptedFrom && !hasAdaptedLicense) problems.push('frontmatter has adapted-from without adapted-license');
  if (hasAdaptedLicense && !hasAdaptedFrom) problems.push('frontmatter has adapted-license without adapted-from');

  const referenced = [...new Set([...fm.matchAll(/\bLICENSE-[a-z0-9-]+\b/g)].map((m) => m[0]))];
  const onDisk = readdirSync(skillDir).filter((file) => file.startsWith('LICENSE'));

  for (const file of referenced) {
    const full = join(skillDir, file);
    if (!existsSync(full)) {
      problems.push(`frontmatter references ${file}, which does not exist`);
    } else if (readFileSync(full, 'utf8').trim() === '') {
      problems.push(`${file} is empty`);
    }
  }

  for (const file of onDisk) {
    if (!referenced.includes(file)) {
      problems.push(`${file} is present on disk but not referenced in frontmatter adapted-license`);
    }
    const text = readFileSync(join(skillDir, file), 'utf8');
    if (/Apache License\s+Version 2\.0/.test(text) && !fm.includes('The material was changed.')) {
      problems.push(`${file} is Apache 2.0, so frontmatter must include "The material was changed."`);
    }
  }

  return problems;
}

describe('upstream license files and attribution metadata', () => {
  for (const { relPath, dir } of SKILLS) {
    test(`${relPath} satisfies license and adapted-from metadata invariants`, () => {
      const skillMd = readFileSync(join(dir, 'SKILL.md'), 'utf8');
      assert.deepEqual(auditSkillLicenses(dir, skillMd), []);
    });
  }

  test('MEI-283 AC8: draft-design/coupling.md credits Khononov', () => {
    const draftDesign = SKILLS.find(({ name }) => name === 'draft-design');
    assert.ok(draftDesign, 'draft-design skill must exist');
    const couplingPath = join(draftDesign.dir, 'coupling.md');
    assert.ok(existsSync(couplingPath), 'draft-design/coupling.md must exist');
    const couplingText = readFileSync(couplingPath, 'utf8');
    assert.match(couplingText, /Khononov/i, 'coupling.md must credit Khononov');
    assert.match(
      couplingText,
      /Balancing Coupling in Software Design/i,
      'coupling.md must name Balancing Coupling in Software Design',
    );
  });
});
