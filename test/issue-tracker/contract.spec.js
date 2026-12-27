import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, discoverSkills, sectionOf, skillMarkdownFiles } from '../helpers/skills.js';

// Every shipped tracker adapter (discovered dynamically under the issue-tracker skill's `trackers/`
// directory) must answer every operation of the 12-operation contract.

const ALL_SKILLS = discoverSkills();
const ISSUE_TRACKER = ALL_SKILLS.find(({ dir }) => existsSync(join(dir, 'trackers')));
assert.ok(ISSUE_TRACKER, 'no issue-tracker skill with a trackers/ directory found under src/skills/');

const OPERATIONS = [
  'List targets',
  'Fetch an item',
  'Search',
  'Create an item',
  'Update an item',
  'Comment',
  'Labels',
  'Epic PRD',
  'Close as duplicate',
  'Frontier',
  'PR link',
  'Move an item',
];

/** The `### <n>. <name>` operations under the contract's `## Operations`. */
function contractOperations(markdown) {
  const body = sectionOf(markdown, 'Operations');
  assert.ok(body !== undefined, 'issue-tracker/SKILL.md has no "## Operations" section');
  return [...body.matchAll(/^### (\d+)\. (.+)$/gm)].map(([, number, name]) => `${number}. ${name.trim()}`);
}

/** Every way an adapter falls short of the contract, one line each. */
export function auditAdapter(markdown, operations) {
  const problems = [];
  if (!sectionOf(markdown, 'Check')?.trim()) problems.push('no "## Check" section');

  const epics = sectionOf(markdown, 'Epics')?.trim();
  if (!epics) problems.push('no "## Epics" section');
  else if (!/^Epic label: (yes|no)\b/m.test(epics)) problems.push('"## Epics" declares no "Epic label: yes|no"');

  const limit = markdown.match(/^Body limit: (.+)$/m);
  if (limit && !/^\d+ characters$/.test(limit[1])) problems.push(`body limit "${limit[1]}" is not "<n> characters"`);

  for (const operation of operations) {
    const body = sectionOf(markdown, operation)?.trim();
    if (body === undefined) problems.push(`operation "${operation}" is missing`);
    else if (!/^\*\*(Native\.|Fallback\.|Native, with fallback:)\*\*/.test(body)) {
      problems.push(`operation "${operation}" is not marked Native, Fallback or Native, with fallback`);
    }
  }
  return problems;
}

/** The capability names `custom.md` asks every adapter report to cover. */
function capabilityNames(markdown) {
  return [...(sectionOf(markdown, 'Capabilities') ?? '').matchAll(/^\| `([^`]+)` \|/gm)].map(([, name]) => name);
}

/** Capabilities an adapter leaves out, so an agent could assume support instead of reading `unknown`. */
export function missingCapabilities(markdown, names) {
  const body = sectionOf(markdown, 'Capabilities') ?? '';
  return names.filter((name) => !new RegExp(`^- ${name}: \\S`, 'm').test(body));
}

const capabilities = capabilityNames(readFileSync(join(ISSUE_TRACKER.dir, 'custom.md'), 'utf8'));
const operations = contractOperations(readFileSync(join(ISSUE_TRACKER.dir, 'SKILL.md'), 'utf8'));
const adapters = readdirSync(join(ISSUE_TRACKER.dir, 'trackers'))
  .filter((file) => file.endsWith('.md'))
  .sort()
  .map((file) => ({
    name: file.replace(/\.md$/, ''),
    text: readFileSync(join(ISSUE_TRACKER.dir, 'trackers', file), 'utf8'),
  }));

describe('the issue-tracker contract', () => {
  test('defines the twelve operations, in order', () => {
    assert.deepEqual(
      operations,
      OPERATIONS.map((name, index) => `${index + 1}. ${name}`),
    );
  });

  test('discovers shipped tracker adapters dynamically', () => {
    assert.ok(adapters.length >= 4, `expected at least 4 shipped adapters, found ${adapters.length}`);
  });

  test('flags an adapter that lacks an operation, naming it', () => {
    const sample = adapters[0].text;
    const without = sample.replace(/^## 5\. Update an item$/m, '## Updating');
    assert.deepEqual(auditAdapter(without, operations), ['operation "5. Update an item" is missing']);
  });

  for (const { name, text } of adapters) {
    test(`the ${name} adapter covers all ${OPERATIONS.length} operations`, () => {
      const problems = auditAdapter(text, operations).map((problem) => `${name}: ${problem}`);
      assert.deepEqual(problems, []);
    });

    test(`the ${name} adapter states every capability, unknown ones included`, () => {
      assert.ok(capabilities.length > 0, 'custom.md lists no capabilities');
      assert.deepEqual(missingCapabilities(text, capabilities), []);
      const dropped = text.replace(/^- Delete: .*$/m, '');
      assert.deepEqual(missingCapabilities(dropped, capabilities), ['Delete']);
    });

    // MEI-303 AC8: one PR of several that deliver one item links to it without closing it.
    test(`the ${name} adapter gives PR link text for closing \`no\``, () => {
      assert.match(sectionOf(text, '11. PR link') ?? '', /closing\s+`no`/i);
    });
  }

  test('MEI-303 AC8: the contract falls back to a non-closing link for closing `no`', () => {
    const link = /^### 11\. PR link\n([\s\S]*?)^### /m.exec(readFileSync(join(ISSUE_TRACKER.dir, 'SKILL.md'), 'utf8'))?.[1] ?? '';
    assert.match(link, /closing `no`, `Part of <id>` and no\s+close line/);
  });
});

describe('setup-katana-skills tracker adapter table', () => {
  test('offers one row per dynamically discovered shipped adapter', () => {
    const setupText = skillMarkdownFiles(join(SKILLS_ROOT, 'setup-katana-skills'))
      .map(({ text }) => text)
      .join('\n\n');
    const offered = [...setupText.matchAll(/^\| `(\w+)` \| `trackers\/\1\.md` \|/gm)].map(([, name]) => name).sort();
    assert.deepEqual(
      offered,
      adapters.map(({ name }) => name),
    );
  });
});
