import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

const read = (path) => readFileSync(new URL(`../../src/skills/sdlc/flows/${path}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
const section = (markdown, heading) => markdown.split(/ (?=## )/).find((part) => part.startsWith(`## ${heading}`)) ?? '';

describe('implement-issue hands each publication to repair-pr (AC2, AC3)', () => {
  const skill = read('implement-issue/SKILL.md');
  const publish = read('implement-issue/repos/publish.md');
  const repair = read('repair-pr/SKILL.md');

  test('each URL is reported and recorded the moment publication yields it', () => {
    for (const [name, text] of [['SKILL.md', section(skill, '9. Open PR')], ['repos/publish.md', publish]]) {
      assert.match(text, /scripts\/monitor\.mjs published <run> --url <url>/, `${name} records each URL with the helper`);
    }
    assert.match(section(skill, '9. Open PR'), /report the URL[^.]* at once/i);
  });

  test('a published PR or set is handed to repair-pr automatically with its verified context', () => {
    const handoff = section(skill, '10. Hand off');
    assert.ok(handoff, 'implement-issue has a handoff step');
    assert.match(handoff, /`repair-pr`/);
    for (const part of ['issue context', 'input', 'publication order', 'checkout', 'base', 'branch', 'verified head', 'evidence']) {
      assert.match(handoff, new RegExp(part), `implement-issue hands over ${part}`);
    }
    const entry = section(repair, 'Invocation');
    for (const field of ['item', 'input', 'publishedAt', 'members', 'url', 'repo', 'checkout', 'base', 'branch', 'verified', 'evidence', 'unfinished']) {
      assert.match(entry, new RegExp(`\\b${field}\\b`), `repair-pr's handoff contract names ${field}`);
    }
    assert.match(publish, /\[hand off\]\(\.\.\/SKILL\.md#10-hand-off\)/, 'a linked set hands off the same way');
  });

  test('a publication that stops partway hands off every known URL and names the unfinished step', () => {
    const handoff = section(skill, '10. Hand off');
    assert.match(handoff, /unfinished/);
    assert.match(handoff, /\bstep\b/);
    assert.match(handoff, /every (?:known )?URL/i);
    assert.match(handoff, /no URL/i, 'without any URL the report names the command that resumes publication');
    assert.match(handoff, /\/implement-issue <input>/);
  });

  test('repair-pr takes the automatic handoff and an explicit request through the same helper', () => {
    assert.match(section(repair, 'Invocation'), /[Aa]utomatic handoff/);
    assert.match(repair, /scripts\/monitor\.mjs start <run> --origin <handoff\|explicit>/);
    assert.match(repair, /scripts\/monitor\.mjs observe <run> --session <session>/);
    assert.match(repair, /scripts\/monitor\.mjs handoff <run> --session <session>/);
  });
});

describe('repair-pr monitors within the run the helper bounds (AC4-AC14)', () => {
  const repair = read('repair-pr/SKILL.md');

  test('the flow follows the helper\'s next step and never charges observation', () => {
    for (const action of ['poll', 'final-assessment', 'handoff']) assert.match(repair, new RegExp(`\`${action}\``));
    assert.match(repair, /`waitSeconds`/);
  });

  test('a joined run makes no write, and an untrusted record is left as it is', () => {
    assert.match(repair, /`role: observer`/);
    assert.match(repair, /`status: untrusted`/);
  });

  test('monitoring keeps each PR\'s review status, whatever CI or the deadline says', () => {
    assert.match(repair, /review status/);
    assert.match(repair, /never `gh pr ready`/);
  });

  test('every unfinished handoff gives the blocker, the remedy and the printed command; merged and closed PRs get a final status', () => {
    const handoff = section(repair, '6. Hand off');
    for (const field of ['blocker', 'remedy', 'command', 'final']) assert.match(handoff, new RegExp(`\`${field}\``));
    assert.match(handoff, /as printed/);
    assert.match(handoff, /`success`/);
    assert.match(handoff, /merged/);
  });
});
