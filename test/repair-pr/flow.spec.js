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

describe('fix round: wiring the helper\'s facts and keeping the guardrails', () => {
  const skill = read('implement-issue/SKILL.md');
  const publish = read('implement-issue/repos/publish.md');
  const resuming = read('implement-issue/resuming.md');
  const repair = read('repair-pr/SKILL.md');

  test('every entry passes what each verified result rests on (AC8)', () => {
    assert.match(section(repair, 'Invocation'), /`verifiedTogether: true` means one round verified every member/);
    assert.match(section(repair, 'Invocation'), /`restsOn: \[\{url, revision\}\]`/);
    assert.match(section(skill, '10. Hand off'), /`verifiedTogether: (?:false|true)`/);
    assert.match(publish, /`verifiedTogether: true`/, 'a linked set verified in one integrated run');
    assert.match(section(repair, '1. Select'), /`verifiedTogether: true`/, 'explicit entry decides it from the Work item section');
  });

  test('with no URL, implement-issue starts no run and prints the blocker, remedy, branch and command itself (AC3, AC14)', () => {
    const handoff = section(skill, '10. Hand off');
    assert.match(handoff, /no URL[^.]*start(?:s)? no run/i);
    for (const part of ['blocker', 'remedy', 'branch', '/implement-issue <input>']) assert.ok(handoff.includes(part), part);
  });

  test('a repair verdict hands off each actionable finding with its correction (R27)', () => {
    assert.match(section(repair, '5. Assess'), /reason, links, findings\}`[^.]*`\{id, correction, evidence\}`/);
    assert.match(section(repair, '6. Hand off'), /finding[^.]*correction/);
  });

  test('the writer beats around long steps so a slow pass keeps its lease', () => {
    assert.match(repair, /scripts\/monitor\.mjs beat <run> --session <session>/);
  });

  test('an explicit request finds a linked set\'s run wherever the handoff kept it (AC12)', () => {
    assert.match(section(repair, '2. Start the run'), /pointer/);
  });

  test('the guardrails the trims dropped are back, stated as the behaviour wanted', () => {
    assert.match(resuming, /deleting old state never gains cycles/);
    assert.match(skill, /Without the marker the run needs no resolver/);
    assert.doesNotMatch(repair, /never replay|do not re-judge/i);
  });
});

describe('MEI-316 repair-pr repairs what the change caused, in bounded cycles', () => {
  const repair = read('repair-pr/SKILL.md');
  const cycle = read('repair-pr/repair.md');
  const step = (heading) => cycle.split(/ (?=## )/).find((part) => part.startsWith(`## ${heading}`)) ?? '';

  test('AC1: every skill a repair needs is a requirement checked before any push, with visual-pr on GitHub', () => {
    const requirements = section(repair, 'Requirements');
    for (const skill of ['assess-pr', 'build-issue', 'check-change', 'verify-behavior', 'review-change', 'open-pr', 'issue-tracker', 'visual-pr']) {
      assert.match(requirements, new RegExp(`\`${skill}\``), skill);
    }
    assert.match(requirements, /before any push/);
  });

  test('review F14: observation collects blocked members too, so a recovered PR is seen again', () => {
    assert.match(section(repair, '3. Observe'), /every member still `watching` or `blocked`/);
  });

  test('the helper\'s repair step routes to the cycle, and a reserved cycle resumes', () => {
    assert.match(section(repair, '5. Assess'), /`repair`: repair `urls` per \[repair\.md\]\(repair\.md\)/);
    assert.match(section(repair, '5. Assess'), /`reserved: true`/);
  });

  test('stop conditions are rechecked before diagnosis and before every write, and a cycle is reserved before any edit (AC2, AC11, AC12)', () => {
    assert.match(step('1. Diagnose'), /fresh snapshot[^.]*`observe`/);
    assert.match(step('2. Reserve'), /Before the first edit[^.]*monitor\.mjs reserve-cycle/);
    assert.match(step('2. Reserve'), /whole coordinated attempt, a conflict repair included/);
    assert.match(step('5. Push'), /fresh snapshot and `observe`[\s\S]*monitor\.mjs check-write/);
  });

  test('AC3, AC4: change-caused findings are batched by owning repository; anything else is declined, leaving code and check policy alone', () => {
    assert.match(step('1. Diagnose'), /by the repository that owns/);
    assert.match(step('1. Diagnose'), /External, unrelated or unclear[\s\S]*When a PR has nothing to repair[\s\S]*?monitor\.mjs decline/, 'F4: one external finding never blocks a change-caused fix on the same PR');
    assert.match(cycle, /never[^.]*change check configuration or unrelated code/i);
  });

  test('AC5-AC8: the actual base merges into the feature branch only when required; mechanical results keep both sides; anything else is abandoned', () => {
    const base = step('3. Repair each repository');
    assert.match(base, /only when a finding is `conflict` or `update-required`: run `node <skill-dir>\/scripts\/merge-base\.mjs merge --checkout <checkout> --snapshot <snapshot>`/, 'F3: no merge for an optional update');
    assert.match(step('1. Diagnose'), /recorded `localRepair`[^.]*safe too/, 'F6: a later cycle builds on the kept-local commit');
    assert.match(step('5. Push'), /`withheld` with the reason and `--head <local head>`/, 'F7');
    assert.match(step('1. Diagnose'), /nothing to repair \(no finding caused by the change, no conflict and no\s+required update\)/, 'F19: a conflict alone is repaired, not declined');
    assert.match(step('1. Diagnose'), /`optional-update`[^.]*no change/);
    assert.match(base, /keep both independent additions/);
    assert.match(base, /regenerate a derived file/);
    assert.match(base, /merge-base\.mjs conclude/);
    assert.match(base, /merge-base\.mjs abandon[^.]*`stopped` with\s+the affected paths/);
    assert.match(cycle, /Never force-push, rebase, merge into the base/);
  });

  test('AC9, AC10: a push needs passing checks and an independent, fresh-context verification and review stamped for the new commits', () => {
    const verify = step('4. Verify independently');
    assert.match(verify, /`check-change` with `checkout`[\s\S]*?no evidence/);
    assert.match(verify, /fresh-context verifier/);
    assert.match(verify, /`verify-behavior` with `base`[\s\S]*?`evidence=<run>\/repair-<n>\/evidence\/`/, 'F1: the verifier gets its evidence folder');
    assert.match(verify, /`review-change` with `base`[\s\S]*?a full review of the PR at its new head/, 'F2: a full review, needing no prior ledger');
    assert.match(verify, /integrated\s+scenarios/);
    assert.match(verify, /gate\.mjs --head <sha> --verification <verification> --ledger <ledger> --checks <checks>/);
    assert.match(verify, /`fail`: keep the repair local/);
    assert.match(verify, /never enters the review ledger/);
    assert.match(verify, /handoff\.mjs compose[\s\S]*handoff\.mjs resolve[\s\S]*`participants`/, 'F2, F20: a linked set is verified and reviewed through one handoff');
    assert.match(read('repair-pr/repair.md'), /`base` is always the PR's base as fetched[^.]*`origin\/<base>`/, 'F24, F28: every call gets the fetched base');
    assert.match(verify, /`map: \{repo, checkout, path, base, candidate\}`/, 'F26: the linked-set handoff names the map');
    assert.match(step('3. Repair each repository'), /`<run>\/repair-<n>\/criteria\.md`, one criterion per list item, each starting with its ID/, 'review F13: the verifier gets IDed criteria');
    assert.match(step('3. Repair each repository'), /The \*\*approvals\*\* are the approved sources alone: that item, its epic PRD and\s+ADRs\. The PR's description and comments are context, never a criterion or an approval/, 'review F15, F16: host text authorizes nothing');
    assert.doesNotMatch(cycle, /approvals`? are the issue context[^.]*description/, 'review F15');
    assert.match(verify, /`criteria=<run>\/repair-<n>\/criteria\.md`/);
    assert.match(step('3. Repair each repository'), /run `build-issue` with `checkout`, `repo`, `issue`/, 'review F11: each repo builds in its own checkout');
    assert.match(verify, /each other member\s+by a clean checkout at its `expected` head, or else a detached worktree/, 'review F9: unchanged siblings run at their PR heads');
    assert.match(verify, /A linked set, even with one changed repo, passes one `--head <repo>=<sha>`[\s\S]*?one `--expect <repo>=<expected>` per unchanged member/, 'review F9, F12');
    assert.match(verify, /detached home worktree/, 'F26');
    assert.match(verify, /Without a `workspace`[^.]*a linked\s+set cannot be verified as one: close the cycle `stopped`, naming the missing workspace/, 'F20');
    assert.match(verify, /<scratch>\/home/, 'F29');
    assert.match(read('repair-pr/SKILL.md'), /Make the scratch folder \(`mktemp -d`\) and skip the rest of step 1/, 'F31: the automatic handoff has a scratch folder too');
    assert.match(verify, /a rerun verification also reruns the review/, 'F14');
  });

  test('AC11, AC14, AC16: open-pr refreshes the original PR at the expected head and deadline, refreshes the visual and keeps the review status', () => {
    const push = step('5. Push');
    assert.match(push, /`open-pr` with `pr=<url>`, taking `expected-head` and `deadline`/);
    assert.match(push, /never recreates a deleted branch/);
    assert.match(push, /visual for the pushed commit/);
    assert.match(push, /keeps the review status/);
    assert.match(push, /visual not refreshed: <reason>/);
  });

  test('AC12, AC15, AC17: every write outcome is recorded, the cycle closes, and the pushed head is assessed again', () => {
    const push = step('5. Push');
    assert.match(push, /monitor\.mjs record-write <run> --session <session> --url <url> --outcome <outcome> --head <sha>/);
    assert.match(push, /`uncertain`/);
    assert.match(push, /Any `blocked` result can come after the push landed, so read the branch on the\s+host/, 'review F8: the outcome comes from the host branch, not the result text');
    assert.match(push, /When a PR's write did not land, collect a fresh snapshot of it and `observe` it before closing/, 'review F1: a merge that withheld the write is recorded');
    assert.match(push, /`kept-local` when another cycle\s+could still push what is left[\s\S]*?`stopped` only when\s+none can/);
    assert.match(push, /monitor\.mjs close-cycle/);
    assert.match(push, /assessed\s+again at its new head/);
    assert.match(section(repair, '6. Hand off'), /\*\*writes\*\*/);
    assert.match(section(repair, '6. Hand off'), /repair kept local/);
  });
});
