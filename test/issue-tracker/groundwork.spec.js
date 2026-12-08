import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { read, skill, withSiblings } from '../helpers/skill-text.js';

// MEI-261: the tracker groundwork later flows build on. The label rename, the PRD in a Linear epic's
// body, the Move an item operation, and the States: and Triage owner: tracker lines.

const ROOT = new URL('../../', import.meta.url);
const flat = (text) => text.replace(/\s+/g, ' ').trim();
const ADAPTERS = ['github', 'gitlab', 'jira', 'linear'];
const adapter = (name) => read(`sdlc/flows/issue-tracker/trackers/${name}.md`);

/** The body of the `## <heading>` section of a Markdown text, up to the next `## `. */
function section(text, heading) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trim().startsWith(`## ${heading}`));
  assert.notEqual(start, -1, `no "## ${heading}" section`);
  const next = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  return lines.slice(start + 1, next === -1 ? undefined : next).join('\n');
}

/** Every file under `dir` (a URL ending in `/`), as `{ path, text }`, skipping caches. */
function filesUnder(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !String(entry.parentPath ?? entry.path).includes('node_modules'))
    .map((entry) => {
      const path = `${entry.parentPath ?? entry.path}/${entry.name}`;
      return { path, text: readFileSync(path, 'utf8') };
    });
}

describe('MEI-261 AC1: the design-deferred label is needs-tech-design everywhere', () => {
  // Built from parts so this spec does not hold the retired name itself.
  const retired = new RegExp(`needs-${'design'}`, 'i');

  test('no published skill, spec or the README names the retired label', () => {
    const files = [
      ...filesUnder(new URL('src/', ROOT)),
      ...filesUnder(new URL('test/', ROOT)),
      { path: 'README.md', text: readFileSync(new URL('README.md', ROOT), 'utf8') },
    ];
    const offenders = files.filter(({ text }) => retired.test(text)).map(({ path }) => path.replace(ROOT.pathname, ''));
    assert.deepEqual(offenders, []);
  });
});

describe('MEI-261 AC2: an epic labelled needs-tech-design is not sliced', () => {
  test('check-ready reports blocked: needs spec', () => {
    assert.match(skill('sdlc/atomic/check-ready').text, /An epic labelled `needs-tech-design` is `blocked: needs spec`/);
  });

  test('slice-spec stops before drafting a slice', () => {
    assert.match(skill('sdlc/flows/slice-spec').text, /labelled `needs-tech-design`.{0,250}Stop before drafting any slice/);
  });
});

describe('MEI-261 AC3 and AC4: the Move an item operation', () => {
  const contract = read('sdlc/flows/issue-tracker/SKILL.md');
  const move = flat(section(contract, 'Operations').split(/^### 12\. Move an item$/m)[1] ?? '');

  test('the contract defines operation 12, Move an item, taking an id and a katana state', () => {
    assert.match(move, /\*\*In\*\*: an id and a katana state/);
    assert.match(move, /\*\*Out\*\*: the new state/);
    assert.match(move, /`States:` line maps/);
  });

  test('AC4: no workflow states, or no mapping, moves nothing and says so to the caller', () => {
    assert.match(move, /\*\*Fallback\*\*: no workflow states, or no mapping for the katana state, moves nothing and says so/);
  });

  for (const name of ADAPTERS) {
    test(`AC3: the ${name} adapter documents its native move`, () => {
      const body = flat(section(adapter(name), '12. Move an item'));
      assert.match(body, /^\*\*(Native\.|Native, with fallback:)\*\*/);
      assert.match(body, /`States:`/);
    });
  }

  test('AC3: the GitHub move sets a Projects status field when the States: line names one', () => {
    assert.match(flat(section(adapter('github'), '12. Move an item')), /Projects status field/);
  });

  test('AC4: every adapter leaves the state unchanged and says so when nothing maps', () => {
    for (const name of ADAPTERS) {
      assert.match(flat(section(adapter(name), '12. Move an item')), /unchanged/, name);
    }
  });
});

describe('MEI-261 AC5 and AC6: the Linear PRD lives in the epic body', () => {
  const linear = adapter('linear');

  test('the Epics section says the PRD is a # Spec section of the epic body', () => {
    assert.match(flat(section(linear, 'Epics')), /The PRD is a `# Spec` section in the epic's body/);
  });

  test('AC5: Epic PRD writes the section after the card, with no Spec: or Card: line, and attaches no document', () => {
    const prd = flat(section(linear, '8. Epic PRD'));
    assert.match(prd, /^\*\*(Native\.|Fallback\.|Native, with fallback:)\*\*/);
    assert.match(prd, /`# Spec` section in the epic's body, after the card/);
    assert.match(prd, /no `Spec:` or `Card:` line/);
    assert.match(prd, /no document/i);
    assert.doesNotMatch(prd, /save_document|get_document/);
  });

  test('AC6: Epic PRD reads the section from the body and patches it by updating the body', () => {
    const prd = flat(section(linear, '8. Epic PRD'));
    assert.match(prd, /Read: [^.]*body/);
    assert.match(prd, /Patch: [^.]*`patch`/);
  });

  test('the Linear adapter no longer asks for documents when it fetches an epic', () => {
    assert.doesNotMatch(flat(section(linear, '2. Fetch an item')), /`documents`/);
  });

  test('slice-spec reads the PRD from the adapter, not from an attached document', () => {
    assert.doesNotMatch(skill('sdlc/flows/slice-spec').text, /a document attached to/);
  });
});

describe('MEI-261 AC7: setup records States: and Triage owner:', () => {
  const tracker = flat(read('setup-katana-skills/tracker.md'));
  const block = read('setup-katana-skills/agents-block.md');
  const contract = flat(read('sdlc/flows/issue-tracker/SKILL.md'));

  test('the tracker lines are Tracker:, Backlog:, WSJF scope:, States: and Triage owner:', () => {
    assert.match(contract, /tracker lines\*\* are `Tracker:`, `Backlog:`, `WSJF scope:`, `States:` and `Triage owner:`/);
  });

  test('the contract places States: and Triage owner: beside the other tracker lines', () => {
    assert.match(contract, /`States:` and `Triage owner:` go under `### Issue tracker`/);
  });

  test('the agents block template carries both lines under the issue tracker subsection', () => {
    const subsection = block.split('\n### Issue tracker\n')[1].split('\n### WSJF\n')[0];
    assert.match(subsection, /States: \{\{states\}\}/);
    assert.match(subsection, /Triage owner: \{\{triage-owner\}\}/);
  });

  test('setup asks for the mapping over every katana state, and for who to tag', () => {
    for (const state of ['needs-info', 'needs-spec', 'needs-tech-design', 'needs-ui-design', 'ready', 'wontfix']) {
      assert.ok(tracker.includes(`\`${state}\``), state);
    }
    assert.match(tracker, /`States: <katana state>=<tracker state>, …`/);
    assert.match(tracker, /`Triage owner: <handle>`/);
  });

  test('setup writes both lines into the tracker lines local file too', () => {
    assert.match(tracker, /holding only the `Tracker:`, `Backlog:`, `WSJF scope:`, `States:` and `Triage owner:` lines/);
  });

  test('the label report names needs-tech-design', () => {
    assert.ok(tracker.includes('`needs-tech-design`'));
  });

  test('picking issue-tracker is enough: the lines are not tied to another skill', () => {
    assert.ok(withSiblings('setup-katana-skills').includes('Triage owner:'));
  });
});
