import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

// MEI-306: setup discovers a custom tracker through MCP, an HTTP API or both, reports its
// compatibility with the 12 operations, and generates, writes and refreshes a Markdown adapter.
// The skills are prose, so each criterion is pinned at the text that carries it.

const SETUP = join(SKILLS_ROOT, 'setup-katana-skills');
const TRACKER = join(SKILLS_ROOT, 'sdlc/adapters/issue-tracker');
const read = (...parts) => readFileSync(join(...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const custom = read(TRACKER, 'custom.md');
const contract = read(TRACKER, 'SKILL.md');
const trackerMd = read(SETUP, 'tracker.md');
const reconfigure = read(SETUP, 'reconfigure.md');

const section = (markdown, title) => flat(sectionOf(markdown, title) ?? '');
/** The `**Other**` bullet of tracker.md's step 2. */
const otherQuestion = flat(/^ {2}- \*\*Other\*\*[\s\S]*?(?=^- \*\*|^ {2}- \*\*)/m.exec(trackerMd)?.[0] ?? '');
/** The `**Refresh adapter**` action of reconfigure.md. */
const refreshAction = flat(/\*\*Refresh adapter\*\*[^]*?(?=\n- \*\*|\n## |$)/.exec(reconfigure)?.[0] ?? '');
/** The fenced adapter template under custom.md's `## Adapter template`. */
const template = /```markdown\n([\s\S]*?)\n```/.exec(sectionOf(custom, 'Adapter template') ?? '')?.[1] ?? '';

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

describe('MEI-306 wiring', () => {
  test('issue-tracker links custom.md from its adapter-file contract', () => {
    assert.match(section(contract, 'Adapter file'), /\[`?custom\.md`?\]\(custom\.md\)/);
  });

  test("setup's Other answer and Refresh adapter action both defer to issue-tracker's custom.md", () => {
    assert.match(otherQuestion, /`custom\.md` in `issue-tracker`'s directory/);
    assert.match(refreshAction, /`custom\.md` in `issue-tracker`'s directory/);
  });
});

describe('MEI-306 discovery and compatibility', () => {
  test('AC1: MCP alone, HTTP alone or both; MCP preferred, HTTP fills gaps; each operation names its connection', () => {
    const connections = section(custom, 'Connections');
    assert.match(connections, /MCP[^.]*HTTP API[^.]*or both/i);
    assert.match(connections, /API-only tracker needs no MCP server/i);
    assert.match(connections, /MCP when [^.]*HTTP for the gaps/i);
    assert.match(connections, /names? the connection (?:of|for) every operation/i);
    assert.match(template, /^\*\*Native\.\*\* Connection: /m);
  });

  test('F1: setup asks which connections to use, including API documentation and a base URL', () => {
    const connections = section(custom, 'Connections');
    assert.match(connections, /ask which connections to use/i);
    assert.match(connections, /API documentation \(a URL or file\) and its base URL/i);
  });

  test('AC2: reads tool definitions and API docs before asking, and asks only for gaps and team decisions', () => {
    const discover = section(custom, 'Discover');
    assert.match(discover, /before asking/i);
    assert.match(discover, /tool definitions/i);
    assert.match(discover, /API documentation/i);
    for (const subject of [
      /filing targets/i,
      /workflow/i,
      /transitions/i,
      /labels/i,
      /structure/i,
      /relations/i,
      /long spec/i,
      /PR links?/i,
    ]) {
      assert.match(discover, subject);
    }
    assert.match(discover, /ask[^.]*only[^.]*(?:leave open|missing)[^.]*team (?:convention|decision)/i);
  });

  test('AC3: the compatibility report covers all 12 operations with native, fallback, missing and untested support', () => {
    const report = section(custom, 'Compatibility report');
    assert.match(report, /all 12 operations/);
    for (const support of ['`native`', '`fallback`', '`missing`', '`documented, untested`']) {
      assert.ok(report.includes(support), `report lacks support value ${support}`);
    }
    assert.match(report, /still untested/i);
  });

  test('AC4: the mandatory operations are judged across all connections together', () => {
    const report = section(custom, 'Compatibility report');
    const mandatory = /\*\*Mandatory\*\*[^*]*/.exec(report)?.[0] ?? '';
    for (const operation of ['Fetch an item', 'Search', 'Create an item', 'Update an item', 'Comment', 'Labels']) {
      assert.ok(mandatory.includes(operation), `mandatory list lacks ${operation}`);
    }
    assert.match(mandatory, /clos/i);
    assert.match(mandatory, /read and write/i);
    assert.match(mandatory, /equivalent metadata/i);
    assert.match(mandatory, /all connections together/i);
  });

  test('AC5: fallbacks cover targets, hierarchy and blockers, in-body PRD, duplicates, PR references and labels-only moves', () => {
    const fallbacks = /\*\*Fallbacks\*\*[^]*?(?=\*\*Gap\*\*)/.exec(section(custom, 'Compatibility report'))?.[0] ?? '';
    assert.match(fallbacks, /List targets[^;]*user picks/i);
    assert.match(fallbacks, /blockers[^;]*(?:lines|text)/i);
    assert.match(fallbacks, /Epic PRD[^;]*`# Spec`/);
    assert.match(fallbacks, /Close as duplicate[^;]*comment[^;]*close/i);
    assert.match(fallbacks, /PR link[^;]*text/i);
    assert.match(fallbacks, /Move an item[^;]*labels only/i);
  });

  test('AC6: a mandatory gap explains remedies, offers only an inactive draft and keeps the configuration; documented-untested may go unverified', () => {
    const gap = /\*\*Gap\*\*[^]*/.exec(section(custom, 'Compatibility report'))?.[0] ?? '';
    assert.match(gap, /blocks activation/i);
    assert.match(gap, /remed/i);
    assert.match(gap, /only[^.]*inactive draft/i);
    assert.match(gap, /no `Tracker:` line names it/i);
    assert.match(gap, /active configuration stays/i);
    assert.match(gap, /`documented, untested`[^.]*unverified setup/i);
    assert.match(otherQuestion, /inactive draft/i);
    assert.match(otherQuestion, /current (?:tracker )?lines stay/i);
    // F6: the gap branch ends there; only the no-gap branch records `Tracker:`, verifies it and asks the lines.
    const [gapBranch, activeBranch = ''] = otherQuestion.split(/\bOtherwise\b/);
    assert.match(gapBranch, /mandatory gap[^.]*inactive draft/i);
    assert.doesNotMatch(gapBranch, /`## Check`|`verify\.md`|`Backlog:`|`Tracker:` holds/);
    assert.match(activeBranch, /`Tracker:` holds that path/);
    assert.match(activeBranch, /`Tracker:` holds that path[^.]*`Backlog:`, `Board:` and `States:`/);
    assert.match(section(trackerMd, 'Step 7: report'), /inactive draft/i);
    // F7: in focused mode, Change tracker that ends in an inactive draft changes no tracker line.
    const changeTracker = flat(/\*\*Change tracker\*\*[^]*?(?=\n- \*\*)/.exec(reconfigure)?.[0] ?? '');
    assert.match(changeTracker, /inactive draft changes no (?:tracker )?line/i);
  });
});

describe('MEI-306 adapter lifecycle', () => {
  test('AC7: the template is a self-contained Markdown adapter with a check, epics and all 12 operations', () => {
    assert.match(template, /^## Check$/m);
    assert.match(template, /^## Epics$/m);
    assert.match(template, /^Epic label: /m);
    assert.match(template, /^## Workflow$/m);
    assert.match(template, /^## Limitations$/m);
    for (const [index, operation] of OPERATIONS.entries()) {
      assert.match(template, new RegExp(`^## ${index + 1}\\. ${operation}$`, 'm'), `template lacks operation ${operation}`);
    }
    const guide = section(custom, 'Adapter template');
    for (const part of [
      /calls?/i,
      /auth/i,
      /request example/i,
      /response/i,
      /pagination/i,
      /body limit/i,
      /workflow/i,
      /transitions?/i,
      /fallback/i,
      /limitations/i,
    ]) {
      assert.match(`${guide} ${flat(template)}`, part);
    }
    assert.match(flat(custom), /no SDK, (?:executable )?script,? (?:or )?(?:new )?plugin/i);
  });

  test('AC8: access prerequisites are explained, and only credential source names are stored', () => {
    const connections = section(custom, 'Connections');
    assert.match(connections, /connected MCP server, environment variables? or a credential manager/i);
    assert.match(connections, /only the source's name/i);
    assert.match(connections, /secrets out of the adapter, previews and reports/i);
    assert.match(connections, /access is missing[^.]*name what is needed/i);
    assert.match(template, /^Credentials: .*source name/m);
  });

  test('AC9: setup previews the adapter and its path, suggests a repo-relative one, allows a gitignored path and confirms before writing', () => {
    assert.match(otherQuestion, /preview (?:the adapter|it) and its path/i);
    // F2: nothing is written in step 2: the adapter joins the step 3 draft, or Apply in focused mode.
    assert.doesNotMatch(otherQuestion, /write it on yes/i);
    assert.match(otherQuestion, /step 3 draft[^.]*Apply/i);
    // F3: an inactive draft also goes to the path the user confirmed.
    assert.match(otherQuestion, /inactive draft (?:at that path|there)/i);
    assert.match(otherQuestion, /`docs\/agents\/trackers\/<name>\.md`/);
    assert.match(otherQuestion, /shared[^.]*gitignored/i);
    assert.match(otherQuestion, /on (?:the user's )?yes|after (?:the user's )?yes|confirm/i);
    assert.match(otherQuestion, /`Tracker:` (?:line )?holds that path/);
    assert.match(flat(contract), /Repo-relative path -> host repo's adapter file/);
  });

  test("AC10: verification is optional and the adapter's discovered requirements pick Backlog, Board and States", () => {
    // MEI-307: verification, Skip included, is offered by issue-tracker's verify.md once the lines are answered.
    assert.match(trackerMd, /^- \*\*Verify\*\*[^]*?`verify\.md` in `issue-tracker`'s directory/m);
    assert.match(otherQuestion, /`Backlog:`, `Board:` and `States:` from (?:its discovery|what (?:it|the adapter) discovered)/i);
  });

  test('AC11: refresh rediscovers, keeps manual edits, lists conflicts, previews the diff and cancel keeps the file', () => {
    const refresh = section(custom, 'Refresh');
    assert.match(refresh, /rediscover/i);
    assert.match(refresh, /compare[^.]*current file/i);
    assert.match(refresh, /keep[^.]*manual (?:customi[sz]ations|edits)/i);
    assert.match(refresh, /conflict/i);
    // F4 (decided: refuse the refresh): a mandatory gap found by a refresh writes nothing.
    assert.match(refresh, /compatibility report/i);
    assert.match(refresh, /mandatory operation[^.]*`missing` refuses the refresh/i);
    assert.match(refresh, /writes? nothing[^.]*keeps? the current adapter/i);
    assert.match(refreshAction, /only when `Tracker:` names a path/i);
    assert.match(refreshAction, /diff/i);
    assert.match(refreshAction, /conflicts?[^.]*(?:user|decide)/i);
    assert.match(refreshAction, /cancel[^.]*(?:keeps|leaves)[^.]*(?:file|adapter)/i);
  });
});
