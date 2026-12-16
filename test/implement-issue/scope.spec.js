import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { sectionOf } from '../helpers/skills.js';

const SCOPE = fileURLToPath(new URL('../../src/skills/sdlc/flows/implement-issue/scripts/scope.mjs', import.meta.url));
const DRAFT_SPEC = fileURLToPath(new URL('../../src/skills/sdlc/atomic/draft-spec/', import.meta.url));
const IMPLEMENT = fileURLToPath(new URL('../../src/skills/sdlc/flows/implement-issue/', import.meta.url));
const SURVEY_AREA = fileURLToPath(new URL('../../src/skills/sdlc/atomic/survey-area/', import.meta.url));
const RESOLVE_WORKSPACE = fileURLToPath(new URL('../../src/skills/sdlc/atomic/resolve-workspace/', import.meta.url));

function scope(args, input = '') {
  return spawnSync(process.execPath, [SCOPE, ...args], { input, encoding: 'utf8' });
}

function parse(markdown) {
  const run = scope(['parse'], markdown);
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

/** The fenced Markdown example of a draft-spec template file that holds a Repository scope section. */
function templateExample(file) {
  const text = readFileSync(join(DRAFT_SPEC, file), 'utf8');
  const blocks = [...text.matchAll(/```markdown\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  return blocks.find((block) => block.includes('## Repository scope')) ?? '';
}

const TEMPLATE_SCOPE = {
  home: '<factory repo>',
  repos: [
    {
      name: '<repo>',
      role: 'target',
      evidence: [{ source: 'item', fact: '<what the item changes there> (R2)' }],
      adrs: [{ id: 'ADR-<n>', owner: '<owning repo>' }],
    },
    {
      name: '<repo>',
      role: 'dependency',
      evidence: [
        { source: 'code', fact: '<module> calls <interface>' },
        { source: 'map', fact: '<feature-id>' },
      ],
      adrs: [],
    },
  ],
};

describe('scope.mjs parse', () => {
  test('the issue and PRD templates carry a Repository scope example the parser reads', () => {
    assert.deepEqual(parse(templateExample('issue-template.md')), TEMPLATE_SCOPE);
    assert.deepEqual(parse(templateExample('templates.md')), TEMPLATE_SCOPE);
  });

  test('survey-area\'s area-notes example carries a Repository scope the parser reads', () => {
    const text = readFileSync(join(SURVEY_AREA, 'SKILL.md'), 'utf8');
    const example = [...text.matchAll(/```markdown\n([\s\S]*?)\n```/g)].map((m) => m[1]).find((block) => block.includes('## Repository scope'));
    assert.ok(example, 'survey-area has no area-notes example with a Repository scope');
    assert.deepEqual(parse(example), {
      home: '<factory repo>',
      repos: [
        { name: '<repo>', role: 'target', evidence: [{ source: 'item', fact: '<what the item changes there>' }], adrs: [{ id: 'ADR-<n>', owner: '<owning repo>' }] },
        { name: '<repo>', role: 'dependency', evidence: [{ source: 'code', fact: '<module> calls <interface>' }], adrs: [] },
      ],
    });
  });

  test('the evidence sources the bindings and the scope rules list are the ones the parser reads', async () => {
    const { SOURCES } = await import(pathToFileURL(SCOPE).href);
    const listed = (file) => {
      const line = readFileSync(file, 'utf8').replace(/\s+/g, ' ').match(/Sources: ((?:`[a-z]+`(?:, | and )?)+)/)?.[1] ?? '';
      return [...line.matchAll(/`([a-z]+)`/g)].map(([, source]) => source).sort();
    };
    for (const file of [join(RESOLVE_WORKSPACE, 'bindings.md'), join(DRAFT_SPEC, 'scope.md')]) {
      assert.deepEqual(listed(file), [...SOURCES].sort(), file);
    }
    for (const source of SOURCES) {
      const row = `## Repository scope\n\nHome: factory\n\n| Repo | Role | Evidence | ADRs |\n|---|---|---|---|\n| api | dependency | ${source}: a fact | none |\n`;
      assert.deepEqual(parse(row).repos[0].evidence, [{ source, fact: 'a fact' }], source);
    }
  });
});

const PRD = `Card: MEI-1

## Requirements
- **R2.** When a shopper opens checkout, the checkout page shall show the order total.
- **R3.** When the order is placed, the orders API shall charge the card.

## Repository scope
Home: factory

| Repo | Role | Evidence | ADRs |
|---|---|---|---|
| shop-web | target | item: checkout page (R2) | ADR-0007 (factory) |
| orders-api | target | item: order total (R3); code: CheckoutService posts to /orders | ADR-0007 (factory), ADR-0003 (orders-api) |
| payments | dependency | code: orders-api PaymentsClient calls /charge; map: checkout-pay | none |

## Implementation decisions
- The page reads the total from the orders API.
`;

describe('scope.mjs parse: shape and rejections', () => {
  test('a single-repo item has no section, and parses to null', () => {
    assert.equal(parse('## What to build\nA thing.\n\n## Key interfaces\n- `X`: y\n'), null);
  });

  test('the section ends at the next heading, and evidence may hold semicolon-free prose', () => {
    assert.deepEqual(parse(PRD).repos.map(({ name, role, evidence, adrs }) => [name, role, evidence.length, adrs.map((a) => `${a.id}@${a.owner}`)]), [
      ['shop-web', 'target', 1, ['ADR-0007@factory']],
      ['orders-api', 'target', 2, ['ADR-0007@factory', 'ADR-0003@orders-api']],
      ['payments', 'dependency', 2, []],
    ]);
  });

  test('a section the tracker re-serialised (padded cells, short rules, escapes) reads the same', () => {
    const published = [
      '## Repository scope',
      '',
      'Home: factory',
      '',
      '| Repo | Role | Evidence | ADRs |',
      '| -- | -- | -- | -- |',
      '| shop\\-web | target | item: checkout page (R2) | ADR\\-0007 (factory) |',
      '| orders\\-api | target | item: order total (R3); code: CheckoutService posts to /orders | ADR\\-0007 (factory), ADR\\-0003 (orders\\-api) |',
      '| payments | dependency | code: orders\\-api PaymentsClient calls /charge; map: checkout\\-pay | none |',
      '',
      '## Key interfaces',
    ].join('\n');
    assert.deepEqual(parse(published), parse(PRD));
  });

  for (const [why, row, message] of [
    ['an unknown role', '| shop-web | owner | item: checkout page | none |', /unknown role "owner"/],
    ['a row with no evidence', '| shop-web | target |  | none |', /at least one evidence item/],
    ['evidence with no source', '| shop-web | target | the checkout page | none |', /names no source/],
    ['a malformed ADR cell', '| shop-web | target | item: checkout page | ADR-0007 |', /ADR cell/],
  ]) {
    test(`rejects ${why}`, () => {
      const run = scope(['parse'], `## Repository scope\nHome: factory\n\n| Repo | Role | Evidence | ADRs |\n|---|---|---|---|\n${row}\n`);
      assert.equal(run.status, 2);
      assert.equal(run.stdout, '');
      assert.match(run.stderr, message);
    });
  }
});

// ---------------------------------------------------------------------------
// The round trip: area notes -> epic PRD -> published slices -> pickup
// ---------------------------------------------------------------------------

const work = mkdtempSync(join(tmpdir(), 'katana-scope-'));
after(() => rmSync(work, { recursive: true, force: true }));

function file(name, text) {
  const path = join(work, name);
  writeFileSync(path, text);
  return path;
}

function check(from, tos, ...flags) {
  const run = scope(['check', '--from', from, ...tos.flatMap((to) => ['--to', to]), ...flags]);
  assert.ok(run.status === 0 || run.status === 1, run.stderr);
  return { clean: run.status === 0, ...JSON.parse(run.stdout) };
}

const CLEAN = { clean: true, noSection: [], lost: [], lostAdrs: [], roleChanges: [], added: [] };

/** An issue as the tracker hands it back, with `rows` as its Repository scope table body. */
function issue(rows) {
  return [
    'Epic: [MEI-1](https://tracker/MEI-1) · Spec: [MEI-1 § Spec](https://tracker/MEI-1#spec) · Covers: R2',
    '',
    '## What to build',
    'Show the order total on the checkout page.',
    '',
    '## Current behaviour',
    'The checkout page shows no total.',
    '',
    ...(rows === null ? [] : ['## Repository scope', '', 'Home: factory', '', '| Repo | Role | Evidence | ADRs |', '| -- | -- | -- | -- |', ...rows, '']),
    '## Key interfaces',
    '- `CheckoutTotal`: new',
    '',
    '## Acceptance criteria',
    '- [ ] AC1 (R2). When a shopper opens checkout, the checkout page shall show the order total.',
  ].join('\n');
}

const SHOP_WEB = '| shop\\-web | target | item: checkout page (R2) | ADR\\-0007 (factory) |';
const ORDERS_AS_DEPENDENCY =
  '| orders\\-api | dependency | item: order total (R3); code: CheckoutService posts to /orders; scope: parent PRD | ADR\\-0007 (factory), ADR\\-0003 (orders\\-api) |';
const ORDERS_AS_TARGET =
  '| orders-api | target | item: order total (R3); code: CheckoutService posts to /orders | ADR-0007 (factory), ADR-0003 (orders-api) |';
const PAYMENTS = '| payments | dependency | code: orders-api PaymentsClient calls /charge; map: checkout-pay | none |';

describe('scope.mjs check: roles and ADRs survive drafting', () => {
  const prd = file('prd.md', PRD);

  test('area notes drafted into an epic PRD keep every row', () => {
    const notes = file('notes.md', `Knowledge base: docs\n\n${PRD.slice(PRD.indexOf('## Repository scope'))}`);
    assert.deepEqual(check(notes, [prd]), CLEAN);
  });

  test('a PRD that drops a row loses that role', () => {
    const dropped = file('prd-dropped.md', PRD.replace(/^\| payments .*\n/m, ''));
    assert.deepEqual(check(prd, [dropped]), { ...CLEAN, clean: false, lost: ['payments'] });
  });

  test('a published slice read back at pickup keeps its roles and ADRs, dropping repos it does not touch', () => {
    const slice = file('slice-1.md', issue([SHOP_WEB, ORDERS_AS_DEPENDENCY]));
    assert.deepEqual(check(prd, [slice], '--slice'), CLEAN);
  });

  test('the slices together keep every PRD row; a repo no slice kept is lost', () => {
    const one = file('slice-a.md', issue([SHOP_WEB, ORDERS_AS_DEPENDENCY]));
    const two = file('slice-b.md', issue([ORDERS_AS_TARGET, PAYMENTS]));
    assert.deepEqual(check(prd, [one, two]), CLEAN);
    assert.deepEqual(check(prd, [one]), { ...CLEAN, clean: false, lost: ['payments'] });
  });

  test('a slice that drops an ADR from a kept row is caught', () => {
    const slice = file('slice-adr.md', issue([SHOP_WEB, ORDERS_AS_DEPENDENCY.replace(', ADR\\-0003 (orders\\-api)', '')]));
    assert.deepEqual(check(prd, [slice], '--slice'), {
      ...CLEAN,
      clean: false,
      lostAdrs: [{ repo: 'orders-api', id: 'ADR-0003', owner: 'orders-api' }],
    });
  });

  test('a target turned dependency needs scope: or decision: evidence', () => {
    const silent = file('slice-role.md', issue([SHOP_WEB, ORDERS_AS_DEPENDENCY.replace('; scope: parent PRD', '')]));
    assert.deepEqual(check(prd, [silent], '--slice'), {
      ...CLEAN,
      clean: false,
      roleChanges: [{ repo: 'orders-api', from: 'target', to: 'dependency' }],
    });
  });

  test('a drafted item that lost the whole section is caught, even as a slice', () => {
    const bare = file('slice-bare.md', issue(null));
    assert.deepEqual(check(prd, [bare], '--slice'), { ...CLEAN, clean: false, noSection: [bare] });
  });

  test('single-repo items carry no section on either side and check clean', () => {
    assert.deepEqual(check(file('single-prd.md', '## Requirements\n- **R1.** x\n'), [file('single.md', issue(null))]), CLEAN);
  });
});

describe('scope.mjs check: revising scope at pickup (AC8)', () => {
  const prd = file('pickup-prd.md', PRD);

  test('a dependency the code revealed is added with code: evidence and keeps the scope clean', () => {
    const revised = file('pickup-dependency.md', issue([SHOP_WEB, ORDERS_AS_DEPENDENCY, '| inventory | dependency | code: CheckoutTotal reads stock from inventory /levels | none |']));
    assert.deepEqual(check(prd, [revised], '--slice'), { ...CLEAN, added: [{ repo: 'inventory', role: 'dependency' }] });
  });

  test('a new target is a decision: without decision: evidence it is a role change', () => {
    const row = (evidence) => `| inventory | target | ${evidence} | none |`;
    const undecided = file('pickup-target.md', issue([SHOP_WEB, row('code: CheckoutTotal reads stock')]));
    assert.deepEqual(check(prd, [undecided], '--slice'), {
      ...CLEAN,
      clean: false,
      added: [{ repo: 'inventory', role: 'target' }],
      roleChanges: [{ repo: 'inventory', from: 'unrelated', to: 'target' }],
    });
    const decided = file('pickup-decided.md', issue([SHOP_WEB, row('code: CheckoutTotal reads stock; decision: inventory shows stock (Engineer)')]));
    assert.deepEqual(check(prd, [decided], '--slice'), { ...CLEAN, added: [{ repo: 'inventory', role: 'target' }] });
  });
});

describe('implement-issue revises scope before choosing a branch (AC8)', () => {
  const step3 = sectionOf(readFileSync(join(IMPLEMENT, 'SKILL.md'), 'utf8'), '3. Branch') ?? '';
  const pickup = readFileSync(join(IMPLEMENT, 'repos', 'scope.md'), 'utf8');

  test('step 3 opens with the scope revalidation, ahead of every branch action', () => {
    const revalidate = step3.indexOf('[repos/scope.md](repos/scope.md)');
    assert.ok(revalidate !== -1, 'step 3 links scope.md');
    for (const action of ['[resuming.md](resuming.md)', '`bare-clone-workflow`', '`git switch -c']) {
      assert.ok(step3.indexOf(action) > revalidate, `${action} comes after the scope revalidation`);
    }
  });

  test('the pickup resolves the workspace, checks the slice against its PRD, and saves a new dependency first', () => {
    assert.match(pickup, /`resolve-workspace` with `item` \(the issue\), `scope`/);
    assert.match(pickup, /scope\.mjs check --from <tmp>\/prd\.md --to <tmp>\/issue\.md --slice/);
    assert.match(pickup, /new dependency[\s\S]*is a fact[\s\S]*only then choose the branch/);
    assert.match(pickup, /new or dropped target\*\* is a decision[\s\S]*design-gate\.md#scope-change/);
  });
});
