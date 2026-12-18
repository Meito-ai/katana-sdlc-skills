import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { discoverSkills, frontmatterOf, sectionOf } from '../helpers/skills.js';
import { COMMIT_TRAILER_KEYS } from '../../src/skills/sdlc/atomic/open-pr/scripts/significant-decisions.mjs';

// Intentionally duplicated files that must stay byte-identical across whichever skills ship a copy.
// Discovered dynamically so adding, moving, or merging skills requires no allowlist updates.
const COPIED_FILES = [
  'interview.md',
  'scripts/inventory.mjs',
  'lifecycle.md',
  'moves.md',
  'pack-contract.md',
  'verification-report.md',
  'restate.md',
  'scripts/check-pack-index.mjs',
  'significance.md',
  'state-rules.md',
  'scripts/state-rules.mjs',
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

  test('every skill shipping interview.md credits grilling in its licence file and frontmatter', () => {
    const holders = SKILLS.filter(({ dir }) => existsSync(join(dir, 'interview.md')));
    for (const { relPath, dir } of holders) {
      const license = join(dir, 'LICENSE-mattpocock-skills');
      assert.ok(existsSync(license), `${relPath} ships interview.md without LICENSE-mattpocock-skills`);
      assert.match(
        readFileSync(license, 'utf8'),
        /interview protocol in interview\.md is adapted from the `grilling` skill/,
        `${relPath}/LICENSE-mattpocock-skills does not credit grilling for interview.md`,
      );
      const fm = frontmatterOf(readFileSync(join(dir, 'SKILL.md'), 'utf8'));
      assert.match(fm, /adapted-from:.*skills\/productivity\/grilling/, `${relPath} frontmatter does not credit grilling`);
    }
  });

  test('MEI-311: the spec, design and setup interviews ship the shared interview guide', () => {
    const expected = [
      'build-up-spec',
      'bug-intake',
      'tech-design',
      'implement-issue',
      'setup-katana-skills',
      'setup-factory-repo',
      'clone-code-repos',
    ];
    for (const name of expected) {
      const skill = SKILLS.find((s) => s.name === name);
      assert.ok(skill, `missing skill ${name}`);
      assert.ok(existsSync(join(skill.dir, 'interview.md')), `${name} lacks interview.md`);
      assert.match(
        readFileSync(join(skill.dir, 'SKILL.md'), 'utf8'),
        /\]\(interview\.md\)/,
        `${name}/SKILL.md does not link interview.md`,
      );
    }
    const guide = readFileSync(join(SKILLS.find((s) => s.name === 'build-up-spec').dir, 'interview.md'), 'utf8');
    for (const rule of ['❓ **Q3 — ', '➡️ **B.**', '(supersedes Q<n>)', 'Yes to all', 'Approve design revision r<n>?']) {
      assert.ok(guide.includes(rule), `interview.md lacks ${rule}`);
    }
  });

  test('F11: 15-field significant-decision and formal-model commit trailers stay in parity across build-issue, address-findings and open-pr', () => {
    assert.equal(COMMIT_TRAILER_KEYS.length, 15);

    const buildDoc = readFileSync(
      join(SKILLS.find((s) => s.name === 'build-issue').dir, 'significant-decisions.md'),
      'utf8',
    );
    const buildKeys = [];
    for (const [, block] of buildDoc.matchAll(/```text\n([\s\S]*?)```/g)) {
      for (const line of block.split('\n')) {
        const match = /^([A-Za-z-]+):/.exec(line.trim());
        if (match) buildKeys.push(match[1]);
      }
    }
    assert.deepEqual(
      buildKeys,
      COMMIT_TRAILER_KEYS,
      'build-issue/significant-decisions.md commit trailers must match open-pr significant-decisions.mjs',
    );

    const attemptsDoc = readFileSync(
      join(SKILLS.find((s) => s.name === 'address-findings').dir, 'attempts.md'),
      'utf8',
    );
    const sigSection = sectionOf(attemptsDoc, 'Significant decisions and formal models');
    assert.ok(sigSection, 'address-findings/attempts.md must have Significant decisions and formal models section');
    const fixKeys = [...sigSection.matchAll(/`([A-Za-z-]+):`/g)]
      .map((m) => m[1])
      .filter((key) => key !== 'Decided');
    assert.deepEqual(
      fixKeys,
      COMMIT_TRAILER_KEYS,
      'address-findings/attempts.md commit trailers must match open-pr significant-decisions.mjs',
    );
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
