import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

// MEI-307: setup offers Skip, Read-only or End-to-end verification of a shipped or custom tracker
// connection, during onboarding, reconfiguration or a later run. The skills are prose, so each
// criterion is pinned at the text that carries it.

const SETUP = join(SKILLS_ROOT, 'setup-katana-skills');
const TRACKER = join(SKILLS_ROOT, 'sdlc/adapters/issue-tracker');
const read = (...parts) => readFileSync(join(...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const verify = read(TRACKER, 'verify.md');
const contract = read(TRACKER, 'SKILL.md');
const custom = read(TRACKER, 'custom.md');
const trackerMd = read(SETUP, 'tracker.md');
const reconfigure = read(SETUP, 'reconfigure.md');
const setupSkill = read(SETUP, 'SKILL.md');

const section = (markdown, title) => flat(sectionOf(markdown, title) ?? '');
/** A `- **<name>**` bullet, up to the next bullet or heading. */
const bullet = (markdown, name) =>
  flat(new RegExp(`^ *- \\*\\*${name}\\*\\*[\\s\\S]*?(?=\\n *- \\*\\*|\\n#|(?![\\s\\S]))`, 'm').exec(markdown)?.[0] ?? '');

const DEFERS_TO_VERIFY = /`verify\.md` in `issue-tracker`'s directory/;

describe('MEI-307 wiring', () => {
  test("issue-tracker links verify.md from its contract, and setup's questions and action defer to it", () => {
    assert.match(flat(contract), /\[`?verify\.md`?\]\(verify\.md\)/);
    assert.match(bullet(trackerMd, 'Verify'), DEFERS_TO_VERIFY);
    assert.match(bullet(reconfigure, 'Verify access'), DEFERS_TO_VERIFY);
  });
});

describe('MEI-307 levels', () => {
  test('AC1: Skip, Read-only and End-to-end are offered at onboarding and reconfiguration, a later run needs no setup, discovery stays apart', () => {
    const levels = section(verify, 'Levels');
    for (const level of ['Skip', 'Read-only', 'End-to-end']) {
      assert.match(levels, new RegExp(`\\*\\*${level}\\*\\*`), `levels lack ${level}`);
    }
    // Onboarding: the Tracker question of a full run; reconfiguration: Change tracker and Verify access.
    assert.match(bullet(reconfigure, 'Change tracker'), /verify/i);
    assert.match(bullet(reconfigure, 'Verify access'), /without repeating setup/i);
    assert.match(flat(verify.split(/^## /m)[0]), /discovery[^.]*(?:reads|never calls)[^.]*verification calls/i);
    assert.match(section(custom, 'Compatibility report'), /verif(?:y|ication)[^.]*`verify\.md`|\[`?verify\.md`?\]/i);
  });

  test('F6: onboarding and Change tracker verify once Backlog, Board and States are answered', () => {
    assert.match(bullet(trackerMd, 'Verify'), /once `Board:` and `States:` are answered, and `Backlog:` when step 2 asks it/i);
    // F6: a full run asks Verify after step 2's Backlog question, never before it.
    assert.match(flat(setupSkill), /branch files' questions\*\*[^.]*tracker\.md's Verify after question 4/i);
    assert.doesNotMatch(bullet(trackerMd, 'A shipped tracker'), /verify/i);
    assert.match(bullet(reconfigure, 'Change tracker'), /`States:`[^.]*then verify/i);
  });

  test('AC2: Skip makes no call and no test write, saves unverified on documented minimum support, and keeps the runtime check', () => {
    const skip = bullet(verify, 'Skip');
    assert.match(skip, /no (?:verification )?call[^.]*no test write/i);
    assert.match(skip, /unverified[^.]*every mandatory operation/i);
    assert.match(skip, /flows? still run[^.]*`## Check`/i);
    assert.match(section(contract, 'Resolve the adapter'), /run `## Check`/i);
  });

  test('AC3: Read-only checks access, lists targets, inspects issues, labels and workflow states where supported, and writes nothing', () => {
    const readOnly = bullet(verify, 'Read-only');
    assert.match(readOnly, /`## Check`/);
    assert.match(readOnly, /List targets/);
    for (const subject of [/Search/, /Fetch/, /Labels/, /workflow states/i]) assert.match(readOnly, subject);
    assert.match(readOnly, /where the adapter supports/i);
    assert.match(readOnly, /creates?, changes? (?:and|or) deletes? nothing/i);
  });
});

describe('MEI-307 end-to-end', () => {
  test('AC4: before End-to-end, disclose writes, notifications, webhooks, automation and cleanup limits; pick a destination, recommend a sandbox, require explicit approval', () => {
    const before = section(verify, 'Before any test write');
    for (const subject of [/writes?/i, /notifications?/i, /webhooks?/i, /automation/i, /cleanup|undone|delete/i]) {
      assert.match(before, subject);
    }
    assert.match(before, /choose[^.]*(?:testing )?destination/i);
    assert.match(before, /recommend[^.]*sandbox/i);
    assert.match(before, /explicit yes|explicit approval/i);
    assert.match(before, /no (?:test )?write before|only after/i);
  });

  test('AC5: test writes touch only identified temporary items in the approved destination; cleanup is attempted after failure; leftovers are linked', () => {
    const writes = section(verify, 'Test writes');
    assert.match(writes, /`\[katana verification\]/);
    assert.match(writes, /approved destination/i);
    assert.match(writes, /only[^.]*(?:items|artifacts) (?:it|this run) created/i);
    assert.match(writes, /never[^.]*existing item/i);
    // F5 (decided): a test epic per the adapter's `## Epics` and its child; Frontier must return the child.
    assert.match(writes, /test epic as its `## Epics` says[^.]*existing Epic label or epic type/i);
    assert.match(writes, /child[^.]*\*\*Frontier\*\*[^.]*`verified` only when it returns the child/i);
    // F7 (decided): the epic checks stay inside the approved destination; the other writes use plain items.
    assert.match(writes, /only when the adapter's epics are items of the approved destination/i);
    assert.match(writes, /outside the destination[^.]*leaves both `documented, untested`/i);
    assert.match(writes, /\*\*Create an item\*\*: the first test item, a plain one/);
    assert.match(writes, /\*\*Close as duplicate\*\*: create a second plain test item/);
    assert.doesNotMatch(writes, /child or blocker/i);
    // F4: End-to-end calls Labels' own write, creating a test label it cleans up.
    // F12 (decided): a label of this run's own, so a rerun never collides and cleanup never takes a label it did not create.
    // F14: the name holds no space, which some trackers' labels reject.
    assert.match(writes, /\*\*Labels\*\*: create this run's test label `katana-verification-<YYYYMMDD-HHMM>`/);
    // F10: the label is scoped to the approved destination, never workspace-wide.
    assert.match(writes, /`katana-verification-<YYYYMMDD-HHMM>` in the approved destination/);
    // F14: a label that exists only while applied is gone once removed, and is no leftover.
    assert.match(section(verify, 'Cleanup'), /exists only while an item carries it[^.]*not a leftover/i);
    assert.doesNotMatch(writes, /create no label/i);
    assert.match(section(verify, 'Cleanup'), /delete this run's test label[^.]*never a label (?:it|this run) did not create/i);
    assert.match(section(verify, 'Before any test write'), /test items and the test label/i);
    // F11: a label cleanup cannot delete is disclosed up front and reported with its link.
    assert.match(section(verify, 'Before any test write'), /a test label the adapter cannot delete stays/i);
    // F14: the disclosure agrees with cleanup about a label that exists only while applied.
    assert.match(section(verify, 'Before any test write'), /cannot delete stays, unless it exists only while an item carries it/i);
    assert.match(section(verify, 'Cleanup'), /test label[^.]*else report it with its link/i);
    // F6 (decided): Move goes to a `States:`-mapped state, as the contract's Move an item takes.
    assert.match(writes, /\*\*Move an item\*\*: move the first test item to a katana state `States:` maps/i);
    // F9 (decided): a move the destination's workflow cannot hold is skipped, as the contract says, and stays untested.
    assert.match(writes, /`States: none`, a workflow without the mapped state[^.]*not on the `Board:` Project[^.]*`documented, untested`, with the reason/i);
    // F13: an access error on a move is `failed`, so On failure offers Fix and continue.
    assert.match(writes, /access error[^.]*missing scope or permission[^.]*`failed`/i);
    // F13: an empty transition list for a user without the permission to move items is an access error.
    assert.match(writes, /empty transition list[^.]*lacks the permission[^.]*`failed`/i);
    assert.doesNotMatch(writes, /any move the adapter skips/i);
    const cleanup = section(verify, 'Cleanup');
    assert.match(cleanup, /even (?:after|when)[^.]*fail/i);
    assert.match(cleanup, /delete[^.]*else close/i);
    assert.match(cleanup, /link/i);
    // F6: a test item added to a `Board:` Project leaves no unreported card.
    assert.match(cleanup, /off a `Board:` Project[^.]*report its card/i);
    assert.match(cleanup, /closed[^.]*(?:still open|could not)|could only be closed/i);
  });

  test('AC6: each operation is verified, documented-untested, failed or unsupported with evidence; no write is inferred from a read; no credentials', () => {
    const report = section(verify, 'Report');
    for (const status of ['`verified`', '`documented, untested`', '`failed`', '`unsupported`']) {
      assert.ok(report.includes(status), `report lacks status ${status}`);
    }
    assert.match(report, /all 12 operations|each of the 12 operations/i);
    assert.match(report, /evidence/i);
    assert.match(report, /failure reason|error/i);
    assert.match(report, /never[^.]*write[^.]*from a (?:successful )?read|read never verifies a write/i);
    // F4: Labels and Comment read and write, so their read alone leaves them untested.
    assert.match(report, /Labels and Comment[^.]*`verified` only by[^.]*write[^.]*Read-only[^.]*`documented, untested`/i);
    assert.match(report, /credential|secret|token/i);
    // F2: the access check has its own line, with the failing call and its output.
    assert.match(report, /`## Check`[^.]*fails?[^.]*failing (?:command or )?call and its output/i);
  });
});

describe('MEI-307 failure and preservation', () => {
  test('AC7: on failure offer retry, fix and continue, save unverified when eligible, or cancel; a missing requirement blocks; a failed check never replaces the configuration', () => {
    const failure = section(verify, 'On failure');
    for (const choice of [/\*\*Retry\*\*/, /\*\*Fix and continue\*\*/, /\*\*Save unverified\*\*/, /\*\*Cancel\*\*/]) {
      assert.match(failure, choice);
    }
    assert.match(failure, /Save unverified\*\*[^.]*only when every mandatory operation/i);
    // F1: eligibility is the adapter's support, so an operation that `failed` on access still qualifies.
    assert.match(failure, /Save unverified\*\*[^.]*supported by the adapter[^.]*`failed`/i);
    assert.match(failure, /`unsupported`[^.]*mandatory[^.]*blocks activation|mandatory[^.]*`unsupported`[^.]*blocks activation/i);
    assert.match(failure, /failed (?:check|verification) (?:alone )?never replaces the active configuration/i);
    // F3: Fix and continue resumes the level from the failed operation, on fresh test items after cleanup.
    assert.match(bullet(verify, 'Fix and continue'), /from the failed operation[^.]*new test items/i);
  });

  test('AC8: the previous configuration stays until a replacement is confirmed; cancel tells configuration apart from undone test writes', () => {
    const keep = section(verify, 'On failure');
    assert.match(flat(verify), /writes? no tracker line|changes? no tracker line/i);
    assert.match(keep, /previous configuration stays[^.]*until[^.]*confirms/i);
    assert.match(bullet(verify, 'Cancel'), /test (?:artifacts|writes)[^.]*(?:apart|separately)/i);
    assert.match(section(reconfigure, 'Apply'), /cancel writes nothing/i);
    assert.match(section(trackerMd, 'Step 7: report'), /verification report/i);
  });
});
