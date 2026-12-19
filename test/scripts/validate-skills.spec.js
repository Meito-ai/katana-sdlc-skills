import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';

const SCRIPT_PATH = new URL('../../scripts/validate-skills.js', import.meta.url).pathname;

const tempRepos = [];
after(() => {
  for (const dir of tempRepos) rmSync(dir, { recursive: true, force: true });
});

/** A repo holding one skill at each of `paths` (under src/skills/), all self-referenced by default. */
function createRepo(
  paths,
  {
    description = 'A skill.',
    body = '',
    siblings = {},
    skillMd,
    skillApm,
    extraRefs = [],
    omitRefs = [],
    repository = 'https://github.com/o/r',
  } = {},
) {
  const repo = mkdtempSync(join(tmpdir(), 'validate-skills-'));
  tempRepos.push(repo);
  const refs = [];
  for (const path of paths) {
    const dir = join(repo, 'src/skills', path);
    mkdirSync(dir, { recursive: true });
    const content =
      skillMd !== undefined
        ? skillMd
        : `---\nname: ${path.split('/').pop()}\ndescription: ${description}\n---\n${body}`;
    writeFileSync(join(dir, 'SKILL.md'), content);
    for (const [file, text] of Object.entries(siblings)) {
      const target = join(dir, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, text);
    }
    if (skillApm !== undefined) writeFileSync(join(dir, 'apm.yml'), skillApm);
    if (!omitRefs.includes(path)) refs.push(`    - ./src/skills/${path}`);
  }
  for (const extra of extraRefs) refs.push(`    - ./src/skills/${extra}`);
  const repoLine = repository ? `repository: ${repository}\n` : '';
  writeFileSync(
    join(repo, 'apm.yml'),
    `name: x\n${repoLine}devDependencies:\n  apm:\n${refs.join('\n')}\n`,
  );
  return repo;
}

const validate = (repo) => spawnSync('node', [SCRIPT_PATH], { cwd: repo, encoding: 'utf8' });

describe('rule 1: frontmatter presence, ASCII and name match', () => {
  test('fails when SKILL.md has no YAML frontmatter block', () => {
    const result = validate(createRepo(['a'], { skillMd: '# No frontmatter\n' }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /src\/skills\/a\/SKILL\.md has no YAML frontmatter block/);
  });

  test('fails when frontmatter contains non-ASCII characters', () => {
    const result = validate(
      createRepo(['a'], { skillMd: '---\nname: a\ndescription: "Uses an em\u2014dash."\n---\n' }),
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /src\/skills\/a\/SKILL\.md frontmatter has non-ASCII characters/);
  });

  test('fails when frontmatter omits name', () => {
    const result = validate(createRepo(['a'], { skillMd: '---\ndescription: "A skill."\n---\n' }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /src\/skills\/a\/SKILL\.md frontmatter has no "name:" field/);
  });

  test('fails when frontmatter name does not match directory name', () => {
    const result = validate(
      createRepo(['a'], { skillMd: '---\nname: different-name\ndescription: "A skill."\n---\n' }),
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /frontmatter name "different-name" != directory name "a"/);
  });

  test('accepts quoted frontmatter name matching the directory', () => {
    const result = validate(createRepo(['a'], { skillMd: '---\nname: "a"\ndescription: "A skill."\n---\n' }));
    assert.equal(result.status, 0, result.stderr);
  });
});

describe('rule 2: description presence and 1,024-character limit', () => {
  test('fails when frontmatter omits description', () => {
    const result = validate(createRepo(['a'], { skillMd: '---\nname: a\n---\n' }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /src\/skills\/a\/SKILL\.md frontmatter has no "description:" field/);
  });

  test('accepts a description of 1,024 characters', () => {
    const result = validate(createRepo(['a'], { description: 'x'.repeat(1024) }));
    assert.equal(result.status, 0, result.stderr);
  });

  test('fails a description over 1,024 characters, naming the skill and length', () => {
    const result = validate(createRepo(['a'], { description: 'x'.repeat(1025) }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /src\/skills\/a\/SKILL\.md description is 1025 chars \(apm limit: 1024\)/);
  });
});

describe('rule 3: root manifest self-references', () => {
  test('fails when a skill has no self-reference in root apm.yml', () => {
    const result = validate(createRepo(['a', 'b'], { omitRefs: ['b'] }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /src\/skills\/b has no self-reference in apm\.yml/);
    assert.doesNotMatch(result.stderr, /src\/skills\/a/);
  });

  test('fails when root apm.yml references a skill that no longer exists', () => {
    const result = validate(createRepo(['a'], { extraRefs: ['gone'] }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /apm\.yml references \.\/src\/skills\/gone but src\/skills\/gone\/SKILL\.md does not exist/);
  });

  test('fails when root apm.yml has no repository URL', () => {
    const result = validate(createRepo(['a'], { repository: null }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /apm\.yml has no "repository:" URL/);
  });
});

describe('rule 4: the SDLC layout rule', () => {
  test('accepts SDLC skills under sdlc/flows, sdlc/atomic, sdlc/adapters, and sdlc/utilities', () => {
    const result = validate(createRepo(['sdlc/flows/a', 'sdlc/atomic/b', 'sdlc/adapters/c', 'sdlc/utilities/d']));
    assert.equal(result.status, 0, result.stderr);
  });

  test('fails and names an SDLC skill in an area folder', () => {
    const result = validate(createRepo(['sdlc/feature-management/old-skill', 'sdlc/flows/a']));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /sdlc\/feature-management\/old-skill/);
    assert.doesNotMatch(result.stderr, /sdlc\/flows\/a/);
  });

  test('fails an SDLC skill directly under sdlc/', () => {
    const result = validate(createRepo(['sdlc/loose']));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /sdlc\/loose/);
  });

  test('leaves skills outside sdlc/ where they are', () => {
    const result = validate(createRepo(['paas/p', 'setup']));
    assert.equal(result.status, 0, result.stderr);
  });
});

describe('rule 5: own-repo dependency ban', () => {
  test('accepts a skill apm.yml declaring an external upstream dependency', () => {
    const skillApm = 'name: a\nversion: 0.1.0\ndependencies:\n  apm:\n    - git: other/skills\n      ref: "^1.0.0"\n';
    const result = validate(createRepo(['a'], { skillApm }));
    assert.equal(result.status, 0, result.stderr);
  });

  for (const [label, dep] of [
    ['git owner/repo subpath', '    - git: o/r/src/skills/other\n      ref: v1.0.0'],
    ['git HTTPS URL', '    - git: https://github.com/o/r\n      path: src/skills/other\n      ref: v1.0.0'],
    ['plain shorthand string', '    - o/r/src/skills/other#v1.0.0'],
    ['case-insensitive owner/repo', '    - git: O/R/src/skills/other'],
  ]) {
    test(`fails when a skill apm.yml declares this repo via ${label}`, () => {
      const skillApm = `name: a\nversion: 0.1.0\ndependencies:\n  apm:\n${dep}\n`;
      const result = validate(createRepo(['a'], { skillApm }));
      assert.equal(result.status, 1);
      assert.match(result.stderr, /src\/skills\/a\/apm\.yml declares a dependency on o\/r itself/);
    });
  }
});

const words = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');

describe('rule 6: the word budget and sibling disclosure', () => {
  test('accepts a description of 35 words', () => {
    const result = validate(createRepo(['a'], { description: words(35) }));
    assert.equal(result.status, 0, result.stderr);
  });

  test('fails a description over 35 words, naming the skill and the count', () => {
    const result = validate(createRepo(['a'], { description: words(36) }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /src\/skills\/a\/SKILL\.md description is 36 words \(budget: 35\)/);
  });

  test('fails a SKILL.md body over 1,500 words, naming the skill and the count', () => {
    const result = validate(createRepo(['a'], { body: `${words(1501)}\n` }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /src\/skills\/a\/SKILL\.md body is 1501 words \(budget: 1500\)/);
  });

  test('says nothing about a body of 1,500 words', () => {
    const result = validate(createRepo(['a'], { body: words(1500) }));
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /budget/);
  });

  test('enforces active-path total word budget on SDLC skills (4,500 words)', () => {
    const ok = validate(
      createRepo(['sdlc/atomic/a'], {
        body: `See [ref](reference.md).\n${words(998)}\n`,
        siblings: { 'reference.md': words(3500) },
      }),
    );
    assert.equal(ok.status, 0, ok.stderr);

    const over = validate(
      createRepo(['sdlc/atomic/a'], {
        body: `See [ref](reference.md).\n${words(998)}\n`,
        siblings: { 'reference.md': words(3501) },
      }),
    );
    assert.equal(over.status, 1);
    assert.match(over.stderr, /src\/skills\/sdlc\/atomic\/a active-path total is 4501 words \(budget: 4500\)/);
  });

  test('implement-issue alone may reach 4,600 active-path words', () => {
    const flow = (extra) => validate(
      createRepo(['sdlc/flows/implement-issue'], {
        body: `See [ref](reference.md).\n${words(998)}\n`,
        siblings: { 'reference.md': words(3550 + extra) },
      }),
    );
    assert.equal(flow(50).status, 0, flow(50).stderr);
    const over = flow(51);
    assert.equal(over.status, 1);
    assert.match(over.stderr, /implement-issue active-path total is 4601 words \(budget: 4600\)/);

    const sibling = validate(
      createRepo(['sdlc/flows/other-flow'], {
        body: `See [ref](reference.md).\n${words(998)}\n`,
        siblings: { 'reference.md': words(3550) },
      }),
    );
    assert.match(sibling.stderr, /other-flow active-path total is 4550 words \(budget: 4500\)/);
  });

  test('counts only the largest markdown file per subdirectory in active-path total', () => {
    const result = validate(
      createRepo(['sdlc/adapters/a'], {
        body: `Adapters live in \`trackers/\`.\n${words(996)}\n`,
        siblings: {
          'trackers/one.md': words(1000),
          'trackers/two.md': words(1000),
          'trackers/three.md': words(1000),
          'trackers/four.md': words(1000),
        },
      }),
    );
    assert.equal(result.status, 0, result.stderr);
  });

  test('enforces active-path total word budget on non-SDLC skills (7,000 words)', () => {
    const ok = validate(
      createRepo(['a'], {
        body: `See [ref](reference.md).\n${words(998)}\n`,
        siblings: { 'reference.md': words(6000) },
      }),
    );
    assert.equal(ok.status, 0, ok.stderr);

    const over = validate(
      createRepo(['a'], {
        body: `See [ref](reference.md).\n${words(998)}\n`,
        siblings: { 'reference.md': words(6001) },
      }),
    );
    assert.equal(over.status, 1);
    assert.match(over.stderr, /src\/skills\/a active-path total is 7001 words \(budget: 7000\)/);
  });

  test('fails when a top-level sibling markdown file is not linked from SKILL.md', () => {
    const result = validate(
      createRepo(['sdlc/atomic/a'], {
        body: 'No link here.\n',
        siblings: { 'orphan.md': 'Unused content.\n' },
      }),
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /src\/skills\/sdlc\/atomic\/a\/orphan\.md is not linked from SKILL\.md/);
  });

  test('fails when a subdirectory with markdown files is not referenced from SKILL.md', () => {
    const result = validate(
      createRepo(['sdlc/adapters/a'], {
        body: 'No mention of adapters folder.\n',
        siblings: { 'trackers/linear.md': 'Adapter.\n' },
      }),
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /src\/skills\/sdlc\/adapters\/a\/trackers\/ is not referenced from SKILL\.md/);
  });
});
