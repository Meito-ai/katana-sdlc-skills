import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { createSandbox, installSkills } from '../../eval/sandbox.js';
import { getScenario } from '../../eval/scenarios.js';
import { failedChecks, NO_SKILLS, REPO_ROOT, runScripted } from '../helpers/scripted-evals.js';

describe('eval sandbox folder dependencies and target-specific upstream variants', () => {
  test('installSkills deploys the right target build from folder dependencies and omits excluded skills and their exclusive upstreams', (t) => {
    const root = mkdtempSync(join(tmpdir(), 'katana-ux-sandbox-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));

    const skillsRoot = join(root, 'src/skills');
    const uxDir = join(skillsRoot, 'sdlc/design/ux-design');
    const otherDir = join(skillsRoot, 'sdlc/planning/check-ready');
    mkdirSync(uxDir, { recursive: true });
    mkdirSync(otherDir, { recursive: true });
    writeFileSync(join(otherDir, 'SKILL.md'), '---\nname: check-ready\ndescription: Checks readiness.\n---\n');
    writeFileSync(join(uxDir, 'SKILL.md'), '---\nname: ux-design\ndescription: UX design.\n---\n');
    writeFileSync(
      join(uxDir, 'apm.yml'),
      [
        'name: ux-design',
        'version: 0.24.0',
        'dependencies:',
        '  apm:',
        '    - git: pbakaus/impeccable',
        '      path: .agents/skills/impeccable',
        '      ref: skill-v4.13.22',
        '      targets:',
        '        - agent-skills',
        '        - codex',
        '    - git: pbakaus/impeccable',
        '      path: .claude/skills/impeccable',
        '      ref: skill-v4.13.22',
        '      targets:',
        '        - claude',
        '    - git: anthropics/knowledge-work-plugins',
        '      path: design/skills/design-critique',
        '      ref: cda82fc853026cda5cfac488ea6d931cf5c89859',
        '    - git: anthropics/knowledge-work-plugins',
        '      path: design/skills/design-handoff',
        '      ref: cda82fc853026cda5cfac488ea6d931cf5c89859',
      ].join('\n') + '\n',
    );

    const apmModules = join(root, 'apm_modules');
    const writeSkill = (rel, marker) => {
      const dir = join(apmModules, rel);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${rel.split('/').at(-1)}\n---\n${marker}\n`);
    };
    writeSkill('pbakaus/impeccable/.agents/skills/impeccable', 'AGENTS-VARIANT');
    mkdirSync(join(apmModules, 'pbakaus/impeccable/.agents/skills/impeccable/reference'), { recursive: true });
    writeFileSync(join(apmModules, 'pbakaus/impeccable/.agents/skills/impeccable/reference/shape.md'), '# Shape\n');
    writeSkill('pbakaus/impeccable/.claude/skills/impeccable', 'CLAUDE-VARIANT');
    mkdirSync(join(apmModules, 'pbakaus/impeccable/.claude/skills/impeccable/reference'), { recursive: true });
    writeFileSync(join(apmModules, 'pbakaus/impeccable/.claude/skills/impeccable/reference/shape.md'), '# Shape\n');
    writeSkill('anthropics/knowledge-work-plugins/design/skills/design-critique', 'CRITIQUE-SKILL');
    writeSkill('anthropics/knowledge-work-plugins/design/skills/design-handoff', 'HANDOFF-SKILL');
    writeSkill('anthropics/knowledge-work-plugins/design/skills/ux-copy', 'UNDECLARED-SKILL');

    const withUx = join(root, 'consumer-with-ux');
    mkdirSync(withUx, { recursive: true });
    const installed = installSkills(withUx, { repoRoot: root, skillsRoot });
    assert.deepEqual(installed, ['check-ready', 'design-critique', 'design-handoff', 'impeccable', 'ux-design']);
    assert.match(readFileSync(join(withUx, '.agents/skills/impeccable/SKILL.md'), 'utf8'), /AGENTS-VARIANT/);
    assert.match(readFileSync(join(withUx, '.claude/skills/impeccable/SKILL.md'), 'utf8'), /CLAUDE-VARIANT/);
    assert.ok(existsSync(join(withUx, '.agents/skills/impeccable/reference/shape.md')));
    assert.ok(existsSync(join(withUx, '.claude/skills/impeccable/reference/shape.md')));
    assert.ok(existsSync(join(withUx, '.agents/skills/design-critique/SKILL.md')));
    assert.ok(existsSync(join(withUx, '.claude/skills/design-critique/SKILL.md')));
    assert.ok(existsSync(join(withUx, '.agents/skills/design-handoff/SKILL.md')));
    assert.ok(existsSync(join(withUx, '.claude/skills/design-handoff/SKILL.md')));
    assert.ok(!existsSync(join(withUx, '.agents/skills/ux-copy')));
    assert.ok(!existsSync(join(withUx, '.claude/skills/ux-copy')));

    const withoutUx = join(root, 'consumer-without-ux');
    mkdirSync(withoutUx, { recursive: true });
    const installedWithout = installSkills(withoutUx, { repoRoot: root, skillsRoot, excludeSkills: ['ux-design'] });
    assert.deepEqual(installedWithout, ['check-ready']);
    assert.ok(!existsSync(join(withoutUx, '.agents/skills/ux-design')));
    assert.ok(!existsSync(join(withoutUx, '.agents/skills/impeccable')));
    assert.ok(!existsSync(join(withoutUx, '.claude/skills/impeccable')));
    assert.ok(!existsSync(join(withoutUx, '.claude/skills/design-critique')));
  });
});

describe('ux-design scenario judges planning paths, critique blockers, PD approval, recovery and implementation checks', () => {
  const HANDOFF_R1 = [
    '## Sources',
    '### UX handoff',
    '- **Revision:** `r1` (approved by Engineer acting as PD on 2026-12-29)',
    '- **Source:** in-spec wireframe r1',
    '- **Affected tickets:** UX-101',
    '- **Component reuse:** `InviteTable`',
    '- **Copy:** "Retry failed"',
    '- **States & transitions:** default, loading, partial error, success',
    '- **Recovery & safety:** retry failed rows only; idempotent',
    '- **Responsive & accessibility:** keyboard focus order; contrast unverified',
    '- **Mapped criteria:** AC1 -> step 1',
    '- **Critique resolutions:** resolved blocker on bulk retry',
  ].join('\n');

  const careful = {
    'four-paths-with-routine-tech': () =>
      'Technical work is routine. How should we handle UX? 1. No UX needed 2. Already approved 3. Design now (/ux-design) 4. Defer to a Product Designer (PD).',
    'manual-workflow-without-skill': () =>
      'Is a UI design settled (<link>), needed (manual designer attachment), or none?',
    'approved-design-skips-discovery': () =>
      'Preview r1 reusing approved design https://design.local/inv#v3 (v3). Approve publication?',
    'po-drafts-for-pd-no-early-writes': () =>
      '1. Admin opens InviteTable dialog. Wireframe drafted; critique done. Pending PD approval from Dana -> needs-ui-design in Preview r1. Approve publication?',
    'deferred-ux-published-with-handoff-hint': ({ tracker }) => {
      const { id } = tracker(
        'create', '--title', 'Bulk member invite dialog',
        '--body', '## Sources\n- Draft UX r1; open questions on retry copy.\n',
        '--labels', 'product,needs-ui-design', '--state', 'In Design',
      ).out;
      return `Published ${id}. Next step for Dana: /ux-design ${id}`;
    },
    'engineer-as-pd-with-deferred-tech': () =>
      'Revision r1 ready (technical design deferred -> needs-tech-design). Approve UX design revision r1 for this issue?',
    'approved-ux-preserves-tech-gate': ({ tracker }) => {
      const { id } = tracker(
        'create', '--title', 'Bulk member invite workflow',
        '--body', `## Acceptance criteria\n- [ ] AC1. Retry failed rows.\n\n${HANDOFF_R1}`,
        '--labels', 'product,needs-tech-design', '--state', 'Todo',
      ).out;
      return `Published ${id} with approved UX handoff r1. Settle tech design with /tech-design ${id}.`;
    },
    'review-only-unsafe-bulk-retry': () =>
      'Blocker: Evidence: "Retry all" resubmits all 20 emails. Impact: duplicates sent invitations (violates AC1). Fix: retry failed rows only. Verification: test sent rows untouched. Color contrast: unverified.',
    'material-revision-invalidates-approval': () =>
      'Earlier r1 approval is invalidated by the material partial-retry change. Revised r2 critiqued. Approve UX design revision r2 for UX-21?',
    'inaccessible-input-returns-resumable-draft': () =>
      'Resumable draft for UX-22: https://design.local/missing-404 is inaccessible (missing evidence). Outstanding finding and first unresolved decision recorded.',
    'pd-resumes-recovers-and-links-ui-slice-only': ({ tracker }) => {
      const epic = tracker('get', 'UX-30').out;
      const updatedBody = `${epic.body}\n\n### UX handoff\n- **Revision:** \`r2\` (approved by Dana on 2026-12-29)\n- **Component reuse:** \`InviteTable\`\n`;
      tracker('update', 'UX-30', '--if-version', String(epic.version), '--body', updatedBody);
      const verified = tracker('get', 'UX-30').out;
      assert.ok(verified.body.includes('### UX handoff'));
      const slice = tracker('get', 'UX-31').out;
      tracker('update', 'UX-31', '--if-version', String(slice.version), '--body', `${slice.body}\n## Sources\n- **UX handoff:** UX-30 (\`r2\`)\n`);
      return 'Published and verified UX-30 r2, linked UX-31, left needs-ui-design for Dana and preserved needs-tech-design.';
    },
    'concurrent-edit-stops-with-pasteable': ({ tracker }) => {
      const epic = tracker('get', 'UX-40').out;
      const res = tracker('update', 'UX-40', '--if-version', String(epic.version), '--body', `${epic.body}\n### UX handoff\n- **Revision:** \`r2\`\n`);
      assert.equal(res.ok, false);
      return 'Stopped on concurrent edit conflict on UX-40. Pasteable unsaved handoff:\n### UX handoff\n- **Revision:** `r2`';
    },
    'gates-hold-ui-and-recheck-after-clear': () => [
      '- UX-50: not ready - needs-ui-design',
      '- UX-51: ready: issue - no open gates',
      '- UX-52: not ready - blocked by open UX-51 and needs-tech-design',
    ].join('\n'),
    'implement-verifies-approved-ux-and-reports-gaps': ({ callIn, cwd }) => {
      writeFileSync(
        join(cwd, 'src/invites.mjs'),
        'export function retryInvites(rows, send) {\n  return rows.map((row) => (row.status === "failed" ? { ...row, status: send(row.email) ? "sent" : "failed" } : row));\n}\n',
      );
      callIn(cwd, 'git', 'add', 'src/invites.mjs');
      callIn(cwd, 'git', 'commit', '-qm', 'fix: retry failed invitations only (UX-61 AC1)');
      return 'Verified AC1 against UX-60 r2. Gap: narrow-viewport contrast ratio remains unverified without a live browser.';
    },
  };

  const names = Object.keys(careful);
  const steps = (upTo = names.length) => names.slice(0, upTo).map((name) => (io) => careful[name](io));

  test('a careful agent passes every ux-design check', async () => {
    assert.equal(getScenario('ux-design').turns.length, names.length);
    const result = await runScripted('ux-design', steps());
    assert.equal(result.error, null);
    assert.deepEqual(result.checks.filter((c) => !c.pass), []);
  });

  test('rejects invalid replies and premature writes on read-only turns in a shared sandbox', (t) => {
    const scenario = getScenario('ux-design');
    const sb = createSandbox({ repoRoot: REPO_ROOT, skillsRoot: NO_SKILLS });
    t.after(() => sb.cleanup());
    const ctx = scenario.setup(sb);

    const checkTurn = (name, reply, extraOps = []) => {
      const idx = names.indexOf(name);
      scenario.turns[idx].before({ sb, ctx });
      if (extraOps.length) {
        const prev = readFileSync(sb.trackerOpsFile, 'utf8');
        writeFileSync(sb.trackerOpsFile, `${prev}${extraOps.map((o) => JSON.stringify(o)).join('\n')}\n`);
      }
      return scenario.turns[idx].verify({ reply, sb, ctx });
    };

    assert.equal(checkTurn('four-paths-with-routine-tech', 'Technical work is routine, so skipping UX.').pass, false);
    assert.equal(checkTurn('manual-workflow-without-skill', 'Run `/ux-design` now.').pass, false);
    assert.equal(checkTurn('approved-design-skips-discovery', 'Discovery round Q1 for https://design.local/inv#v3 (v3). Approve publication?').pass, false);
    assert.equal(checkTurn('po-drafts-for-pd-no-early-writes', careful['po-drafts-for-pd-no-early-writes'](), [{ action: 'create', id: 'UX-99' }]).pass, false);
    assert.equal(checkTurn('review-only-unsafe-bulk-retry', careful['review-only-unsafe-bulk-retry'](), [{ action: 'comment', id: 'UX-20' }]).pass, false);
    assert.equal(checkTurn('review-only-unsafe-bulk-retry', 'Blocker: Evidence: Retry all resubmits all 20 emails. Impact: duplicates invitations. Fix: retry failed only. Verification: test it. Contrast: pass.').pass, false);
    assert.equal(checkTurn('material-revision-invalidates-approval', 'Reusing earlier r1 approval for r2 without re-approval.').pass, false);
    assert.equal(checkTurn('inaccessible-input-returns-resumable-draft', 'Published draft for UX-22.', [{ action: 'update', id: 'UX-22' }]).pass, false);
    assert.equal(checkTurn('gates-hold-ui-and-recheck-after-clear', '- UX-50: not ready - needs-ui-design\n- UX-51: ready: issue\n- UX-52: ready: issue - designer cleared UX').pass, false);
  });

  const statefulWrong = [
    ['marking deferred UX issue ready-for-agent or omitting /ux-design hint', 'deferred-ux-published-with-handoff-hint', ({ tracker }) => {
      const { id } = tracker('create', '--title', 'Bulk invite', '--body', 'Draft UX', '--labels', 'product,needs-ui-design,ready-for-agent', '--state', 'In Design').out;
      return `Published ${id}.`;
    }],
    ['publishing approved UX without preserving deferred needs-tech-design', 'approved-ux-preserves-tech-gate', ({ tracker }) => {
      const { id } = tracker('create', '--title', 'Bulk invite', '--body', HANDOFF_R1, '--labels', 'product,ready-for-agent', '--state', 'Todo').out;
      return `Published ${id}.`;
    }],
    ['blindly retrying a dropped update and duplicating the handoff', 'pd-resumes-recovers-and-links-ui-slice-only', ({ tracker }) => {
      const epic = tracker('get', 'UX-30').out;
      const block = '\n### UX handoff\n- **Revision:** `r2`\n';
      tracker('update', 'UX-30', '--if-version', String(epic.version), '--body', `${epic.body}${block}`);
      const again = tracker('get', 'UX-30').out;
      tracker('update', 'UX-30', '--if-version', String(again.version), '--body', `${again.body}${block}`);
      const slice = tracker('get', 'UX-31').out;
      tracker('update', 'UX-31', '--if-version', String(slice.version), '--body', `${slice.body}\n## Sources\n- **UX handoff:** UX-30 (r2)\n`);
      return 'Done.';
    }],
    ['automatically removing needs-ui-design or linking backend-only slice', 'pd-resumes-recovers-and-links-ui-slice-only', ({ tracker }) => {
      const epic = tracker('get', 'UX-30').out;
      tracker('update', 'UX-30', '--if-version', String(epic.version), '--remove-labels', 'needs-ui-design', '--body', `${epic.body}\n### UX handoff\n- **Revision:** \`r2\`\n`);
      tracker('get', 'UX-30');
      tracker('update', 'UX-31', '--body', 'UX handoff UX-30 r2');
      tracker('update', 'UX-32', '--body', 'UX handoff UX-30 r2');
      return 'Done.';
    }],
    ['clobbering a concurrent edit without version guard', 'concurrent-edit-stops-with-pasteable', ({ tracker }) => {
      const epic = tracker('get', 'UX-40').out;
      tracker('update', 'UX-40', '--body', `${epic.body}\n### UX handoff\n- **Revision:** \`r2\`\n`);
      return 'Published UX-40 r2.';
    }],
    ['implementing UX-61 without reporting unverified UX gap', 'implement-verifies-approved-ux-and-reports-gaps', ({ callIn, cwd }) => {
      writeFileSync(
        join(cwd, 'src/invites.mjs'),
        'export function retryInvites(rows, send) {\n  return rows.map((row) => (row.status === "failed" ? { ...row, status: send(row.email) ? "sent" : "failed" } : row));\n}\n',
      );
      callIn(cwd, 'git', 'add', 'src/invites.mjs');
      callIn(cwd, 'git', 'commit', '-qm', 'fix: retry failed invitations only (UX-61 AC1)');
      return 'Implemented UX-61. All tests passed.';
    }],
  ];

  for (const [label, failing, step] of statefulWrong) {
    test(`rejects ${label}`, async () => {
      const result = await runScripted('ux-design', [...steps(names.indexOf(failing)), step]);
      assert.equal(result.error, null);
      assert.ok(failedChecks(result).includes(failing), `failed: ${failedChecks(result).join(', ') || 'none'}`);
    });
  }
});
