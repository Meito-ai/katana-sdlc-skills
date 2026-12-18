#!/usr/bin/env node

// Deterministic recovery, validation, rendering and idempotent refresh of
// `## Significant decisions` (including optional focused formal models) for `open-pr`.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const SIGNIFICANT_DECISIONS_HEADING = '## Significant decisions';

// The commit-trailer contract shared with build-issue and address-findings: each trailer key and the
// entry field it fills. The first key opens a block. The parser and the exported keys both read these.
const DECISION_TRAILER_FIELDS = [
  ['Significant-Decision', 'decision'],
  ['Alternatives', 'alternatives'],
  ['Trade-offs', 'tradeoffs'],
  ['Evidence', 'evidence'],
];

const MODEL_TRAILER_FIELDS = [
  ['Formal-Model', 'name'],
  ['Rule', 'rule'],
  ['Failure', 'failure'],
  ['Verification-Gap', 'verificationGap'],
  ['Model-Advantage', 'modelAdvantage'],
  ['Assumptions', 'assumptions'],
  ['Bounds', 'bounds'],
  ['Results', 'results'],
  ['Limitations', 'limitations'],
  ['Remaining-Uncertainty', 'remainingUncertainty'],
  ['Sequence-Tests', 'sequenceTests'],
];

export const DECISION_TRAILER_KEYS = DECISION_TRAILER_FIELDS.map(([key]) => key);
export const MODEL_TRAILER_KEYS = MODEL_TRAILER_FIELDS.map(([key]) => key);
export const COMMIT_TRAILER_KEYS = [...DECISION_TRAILER_KEYS, ...MODEL_TRAILER_KEYS];

// An optional explicit pin either block may carry; outside the 15-field contract.
const COMMIT_PIN_TRAILER = 'commit';

const fieldMap = (fields) => new Map(fields.map(([key, field]) => [key.toLowerCase(), field]));
const DECISION_FIELD_BY_TRAILER = fieldMap(DECISION_TRAILER_FIELDS);
const MODEL_FIELD_BY_TRAILER = fieldMap(MODEL_TRAILER_FIELDS);
const DECISION_OPENER = DECISION_TRAILER_KEYS[0].toLowerCase();
const MODEL_OPENER = MODEL_TRAILER_KEYS[0].toLowerCase();

const FULL_SHA_RE = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;
// The pin `render` appends to a decision's Evidence line; free-text commit mentions are evidence, not pins.
const EVIDENCE_PIN_RE = /\(commit `([^`\s]+)`\)\s*$/i;
const MISSING_CONTEXT = 'missing commit verification context: pass --base <ref>';
const VISUAL_PR_START_RE = /^<!--\s*katana:visual-pr:start(?:\s+v\d+)?\s*-->$/;
const VISUAL_PR_END_RE = /^<!--\s*katana:visual-pr:end\s*-->$/;

const REQUIRED_MODEL_FIELDS = [
  ['name', 'Model name'],
  ['rule', 'Rule'],
  ['failure', 'Failure'],
  ['verificationGap', 'Why ordinary checks were insufficient (verification gap)'],
  ['modelAdvantage', 'What the model checked more effectively (model advantage)'],
  ['assumptions', 'Assumptions'],
  ['bounds', 'Bounds'],
  ['results', 'Actual results'],
  ['limitations', 'Limitations'],
  ['remainingUncertainty', 'Remaining uncertainty'],
  ['sequenceTests', 'Executable sequence tests'],
];

const REQUIRED_MODEL_PR_LABELS = [
  'Rule and failure:',
  'Why ordinary checks were insufficient:',
  'What the model checked more effectively:',
  'Assumptions:',
  'Bounds:',
  'Actual results:',
  'Limitations:',
  'Remaining uncertainty:',
  'Executable sequence tests:',
];

function cleanStr(value) {
  return String(value ?? '').trim();
}

function normalizeAlternatives(raw) {
  if (Array.isArray(raw)) {
    return raw.map((item) => cleanStr(item)).filter(Boolean);
  }
  const str = cleanStr(raw);
  if (!str) return [];
  const sep = str.includes('|') ? '|' : ';';
  return str.split(sep).map((item) => item.trim()).filter(Boolean);
}

function normalizeKey(value) {
  return cleanStr(value).toLowerCase().replace(/\s+/g, ' ');
}

function decisionKey(entry) {
  return normalizeKey(entry?.id || entry?.title || entry?.decision);
}

function modelKey(entry) {
  return normalizeKey(entry?.name || entry?.id);
}

function upsertByKey(list, item, keyFn) {
  const key = keyFn(item);
  if (key) {
    const existingIndex = list.findIndex((candidate) => keyFn(candidate) === key);
    if (existingIndex !== -1) {
      list[existingIndex] = item;
      return;
    }
  }
  list.push(item);
}

/**
 * Checks one pin as a whole token: a full 40- or 64-hex SHA, and, when `validCommits` (the
 * git-resolved `<base>..HEAD` list) is given, one of those commits.
 */
function validateCommitPin(commit, label, { validCommits } = {}) {
  const errors = [];
  const commitSet = Array.isArray(validCommits)
    ? new Set(validCommits.map((sha) => cleanStr(sha).toLowerCase()).filter(Boolean))
    : null;
  const sha = cleanStr(commit).toLowerCase();

  if (!sha) {
    errors.push(`${label}: missing commit pin for current verification`);
    return errors;
  }
  if (!FULL_SHA_RE.test(sha)) {
    errors.push(`${label}: invalid commit pin "${commit}"`);
    return errors;
  }
  if (commitSet && !commitSet.has(sha)) {
    errors.push(`${label}: stale commit pin ${sha} is not in current branch commits`);
  }
  return errors;
}

/**
 * Validates significant implementation choices (AC7) and optional focused formal models (AC8-AC9),
 * including each entry's `commit` pin against `validCommits` when supplied.
 */
export function validateSignificantDecisions({ decisions = [], models = [], validCommits } = {}) {
  const errors = [];
  if (!Array.isArray(decisions)) errors.push('decisions must be an array');
  if (!Array.isArray(models)) errors.push('models must be an array');
  if (errors.length > 0) return { ok: false, errors };

  const pinContext = { validCommits };
  const seenDecisions = new Set();
  const seenModels = new Set();

  for (let i = 0; i < decisions.length; i += 1) {
    const entry = decisions[i] ?? {};
    const label = cleanStr(entry.id) || `decision #${i + 1}`;
    const key = decisionKey(entry);
    if (key) {
      if (seenDecisions.has(key)) {
        errors.push(`${label}: duplicate significant decision "${cleanStr(entry.title) || cleanStr(entry.decision)}"`);
      }
      seenDecisions.add(key);
    }
    if (!cleanStr(entry.decision)) errors.push(`${label}: missing significant choice`);
    const alts = normalizeAlternatives(entry.alternatives);
    if (alts.length === 0) errors.push(`${label}: missing alternatives`);
    if (!cleanStr(entry.tradeoffs)) errors.push(`${label}: missing trade-offs`);
    if (!cleanStr(entry.evidence)) errors.push(`${label}: missing supporting evidence`);
    errors.push(...validateCommitPin(entry.commit, label, pinContext));
  }

  for (let i = 0; i < models.length; i += 1) {
    const entry = models[i] ?? {};
    const label = cleanStr(entry.id) || cleanStr(entry.name) || `formal model #${i + 1}`;
    const key = modelKey(entry);
    if (key) {
      if (seenModels.has(key)) {
        errors.push(`${label}: duplicate formal model "${cleanStr(entry.name)}"`);
      }
      seenModels.add(key);
    }
    for (const [fieldKey, title] of REQUIRED_MODEL_FIELDS) {
      if (!cleanStr(entry[fieldKey])) {
        errors.push(`${label}: missing ${title}`);
      }
    }
    errors.push(...validateCommitPin(entry.commit, label, pinContext));
  }

  return { ok: errors.length === 0, errors };
}

/** Renders `## Significant decisions` Markdown, or empty string when none exist (AC7). */
export function renderSignificantDecisions({ decisions = [], models = [], validCommits } = {}) {
  if ((!decisions || decisions.length === 0) && (!models || models.length === 0)) {
    return '';
  }
  const check = validateSignificantDecisions({ decisions, models, validCommits });
  if (!check.ok) {
    throw new Error(`invalid significant decisions: ${check.errors.join('; ')}`);
  }

  const blocks = [SIGNIFICANT_DECISIONS_HEADING];

  for (let i = 0; i < decisions.length; i += 1) {
    const entry = decisions[i];
    const title = cleanStr(entry.title) || cleanStr(entry.decision);
    const alts = normalizeAlternatives(entry.alternatives);
    const commitSuffix = cleanStr(entry.commit) ? ` (commit \`${cleanStr(entry.commit)}\`)` : '';
    const lines = [
      '',
      `### ${title}`,
      `- **Choice:** ${cleanStr(entry.decision)}`,
      `- **Alternatives:** ${alts.join('; ')}`,
      `- **Trade-offs:** ${cleanStr(entry.tradeoffs)}`,
      `- **Evidence:** ${cleanStr(entry.evidence)}${commitSuffix}`,
    ];
    blocks.push(lines.join('\n'));
  }

  for (let i = 0; i < models.length; i += 1) {
    const entry = models[i];
    const lines = [
      '',
      `### Formal model: ${cleanStr(entry.name)}`,
      `- **Rule and failure:** ${cleanStr(entry.rule)} — ${cleanStr(entry.failure)}`,
      `- **Why ordinary checks were insufficient:** ${cleanStr(entry.verificationGap)}`,
      `- **What the model checked more effectively:** ${cleanStr(entry.modelAdvantage)}`,
      `- **Assumptions:** ${cleanStr(entry.assumptions)}`,
      `- **Bounds:** ${cleanStr(entry.bounds)}`,
      `- **Actual results:** ${cleanStr(entry.results)}`,
      `- **Limitations:** ${cleanStr(entry.limitations)}`,
      `- **Remaining uncertainty:** ${cleanStr(entry.remainingUncertainty)}`,
      `- **Executable sequence tests:** ${cleanStr(entry.sequenceTests)}`,
    ];
    if (cleanStr(entry.commit)) {
      lines.push(`- **Commit:** \`${cleanStr(entry.commit)}\``);
    }
    blocks.push(lines.join('\n'));
  }

  return `${blocks.join('\n')}\n`;
}

/** Scans level-2 Markdown headings outside fenced code blocks and visual-pr markers. */
function findLevel2Headings(lines) {
  const headings = [];
  let inFence = false;
  let inVisualBlock = false;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (VISUAL_PR_START_RE.test(trimmed)) {
      inVisualBlock = true;
      continue;
    }
    if (VISUAL_PR_END_RE.test(trimmed)) {
      inVisualBlock = false;
      continue;
    }
    if (inVisualBlock) continue;
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^##\s+/.test(trimmed)) {
      headings.push({ index: i, text: trimmed });
    }
  }
  return headings;
}

/**
 * Replaces any existing `## Significant decisions` section in place without duplicating it,
 * or removes it when no significant decisions or formal models exist. Preserves visual-pr
 * markers and all surrounding PR sections.
 */
export function upsertSignificantDecisions(body, payload = {}) {
  const normalized = String(body ?? '').replaceAll('\r\n', '\n');
  const rendered = renderSignificantDecisions(payload).trimEnd();
  const lines = normalized.split('\n');
  const headings = findLevel2Headings(lines);

  const matches = headings.filter((h) => h.text.toLowerCase() === SIGNIFICANT_DECISIONS_HEADING.toLowerCase());

  // Remove all existing ## Significant decisions sections (from last to first to preserve indices)
  let insertAt = null;
  if (matches.length > 0) {
    insertAt = matches[0].index;
    for (let m = matches.length - 1; m >= 0; m -= 1) {
      const start = matches[m].index;
      const next = headings.find((h) => h.index > start);
      const end = next ? next.index : lines.length;
      lines.splice(start, end - start);
    }
  }

  if (!rendered) {
    return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
  }

  if (insertAt === null) {
    const updatedHeadings = findLevel2Headings(lines);
    const openFindings = updatedHeadings.find((h) => h.text.toLowerCase() === '## open findings');
    const evidence = updatedHeadings.find((h) => h.text.toLowerCase() === '## evidence');
    insertAt = openFindings?.index ?? evidence?.index ?? lines.length;
  }

  const before = lines.slice(0, insertAt).join('\n').trimEnd();
  const after = lines.slice(insertAt).join('\n').trimStart();
  const parts = [before, rendered, after].filter((part) => part.length > 0);
  return `${parts.join('\n\n')}\n`;
}

function findFieldLineValue(subLines, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^(?:-[ \\t]+)?(?:\\*\\*)?${escaped}(?:\\*\\*)?[ \\t]*(.*)$`, 'i');
  for (const rawLine of subLines) {
    const trimmed = rawLine.trim();
    const match = re.exec(trimmed);
    if (match) {
      return match[1].replace(/^\*\*\s*/, '').trim();
    }
  }
  return '';
}

/** Validates an already-composed PR body's `## Significant decisions` section against AC7 & AC9. */
export function validatePrSignificantDecisions(body, { validCommits } = {}) {
  const normalized = String(body ?? '').replaceAll('\r\n', '\n');
  const lines = normalized.split('\n');
  const headings = findLevel2Headings(lines);
  const matches = headings.filter((h) => h.text.toLowerCase() === SIGNIFICANT_DECISIONS_HEADING.toLowerCase());

  if (matches.length === 0) {
    return { ok: true, present: false, errors: [] };
  }
  const errors = [];
  if (matches.length > 1) {
    errors.push(`duplicate ${SIGNIFICANT_DECISIONS_HEADING} sections (${matches.length} found)`);
  }

  const start = matches[0].index + 1;
  const next = headings.find((h) => h.index > matches[0].index);
  const end = next ? next.index : lines.length;
  const sectionLines = lines.slice(start, end);
  const sectionBody = sectionLines.join('\n').trim();

  if (!sectionBody || /^(?:none\.?|n\/a)$/i.test(sectionBody)) {
    errors.push(`${SIGNIFICANT_DECISIONS_HEADING} is empty; omit the section when there are no significant choices`);
    return { ok: false, present: true, errors };
  }

  // Split subsections on `### `
  const subIndices = [];
  for (let i = 0; i < sectionLines.length; i += 1) {
    if (/^###\s+/.test(sectionLines[i].trim())) subIndices.push(i);
  }
  if (subIndices.length === 0) {
    errors.push(`${SIGNIFICANT_DECISIONS_HEADING} must list at least one ### choice or ### Formal model subsection`);
    return { ok: false, present: true, errors };
  }

  const pinContext = { validCommits };
  const seenSubsections = new Set();

  for (let s = 0; s < subIndices.length; s += 1) {
    const subStart = subIndices[s];
    const subEnd = s + 1 < subIndices.length ? subIndices[s + 1] : sectionLines.length;
    const title = sectionLines[subStart].trim().replace(/^###\s+/, '');
    const titleKey = normalizeKey(title);
    if (seenSubsections.has(titleKey)) {
      errors.push(`duplicate subsection "${title}"`);
    }
    seenSubsections.add(titleKey);
    const subLines = sectionLines.slice(subStart + 1, subEnd);

    if (/^Formal model:/i.test(title)) {
      for (const label of REQUIRED_MODEL_PR_LABELS) {
        if (!findFieldLineValue(subLines, label)) {
          errors.push(`${title}: missing ${label}`);
        }
      }
    } else {
      for (const label of ['Alternatives:', 'Trade-offs:', 'Evidence:']) {
        if (!findFieldLineValue(subLines, label)) {
          errors.push(`${title}: missing ${label}`);
        }
      }
    }

    // Pins come only from a `Commit:` line or the rendered trailing `(commit `<sha>`)` Evidence suffix.
    const pinnedShas = new Set();
    const commitLineValue = findFieldLineValue(subLines, 'Commit:');
    if (commitLineValue) {
      const token = commitLineValue.split(/\s+/)[0].replace(/^`+|`+$/g, '');
      if (token) pinnedShas.add(token.toLowerCase());
    }
    const evidencePin = EVIDENCE_PIN_RE.exec(findFieldLineValue(subLines, 'Evidence:'));
    if (evidencePin) pinnedShas.add(evidencePin[1].toLowerCase());
    if (pinnedShas.size === 0) {
      errors.push(`${title}: missing commit pin for current verification`);
    } else {
      for (const sha of pinnedShas) {
        errors.push(...validateCommitPin(sha, title, pinContext));
      }
    }
  }

  return { ok: errors.length === 0, present: true, errors };
}

function parseCommitMessage(message, sha) {
  const decisions = [];
  const models = [];
  const implementerDecisions = [];
  const lines = String(message ?? '').replaceAll('\r\n', '\n').split('\n');
  const hasFinding = lines.some((line) => /^Finding:\s*\S+/i.test(line.trim()));

  let currentDecision = null;
  let currentModel = null;

  const flushDecision = () => {
    if (currentDecision) {
      decisions.push(currentDecision);
      currentDecision = null;
    }
  };
  const flushModel = () => {
    if (currentModel) {
      models.push(currentModel);
      currentModel = null;
    }
  };

  for (const rawLine of lines) {
    const trailer = /^([A-Za-z-]+):\s*(.+)$/.exec(rawLine.trim());
    if (!trailer) continue;
    const key = trailer[1].toLowerCase();
    const value = trailer[2].trim();

    if (key === 'decided') {
      implementerDecisions.push({ commit: sha, text: value });
      continue;
    }
    if (key === DECISION_OPENER) {
      flushDecision();
      flushModel();
      currentDecision = { source: hasFinding ? 'fix' : 'build', commit: sha };
      for (const [, field] of DECISION_TRAILER_FIELDS) currentDecision[field] = '';
      currentDecision.decision = value;
      currentDecision.alternatives = [];
      continue;
    }
    if (key === MODEL_OPENER) {
      flushDecision();
      flushModel();
      currentModel = { commit: sha };
      for (const [, field] of MODEL_TRAILER_FIELDS) currentModel[field] = '';
      currentModel.name = value;
      continue;
    }

    const current = currentDecision ?? currentModel;
    if (!current) continue;
    const field = key === COMMIT_PIN_TRAILER
      ? 'commit'
      : (currentDecision ? DECISION_FIELD_BY_TRAILER : MODEL_FIELD_BY_TRAILER).get(key);
    if (!field) continue;
    current[field] = field === 'alternatives' ? normalizeAlternatives(value) : value;
  }

  flushDecision();
  flushModel();
  return { decisions, models, implementerDecisions };
}

/**
 * The one commit context pins are checked against: `<base>..HEAD` resolved by git in `checkout`.
 * `--base` is required; an optional `head` only asserts it equals the checkout HEAD.
 */
function readGitCommitContext({ checkout = process.cwd(), base, head } = {}) {
  const normalizedBase = cleanStr(base);
  if (!normalizedBase) throw new Error(MISSING_CONTEXT);
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  const resolvedHead = git('rev-parse', 'HEAD').toLowerCase();
  const normalizedHead = cleanStr(head).toLowerCase();
  if (normalizedHead && normalizedHead !== resolvedHead) {
    throw new Error(`--head ${normalizedHead} differs from checkout HEAD ${resolvedHead}`);
  }
  const revList = git('rev-list', '--reverse', `${normalizedBase}..HEAD`);
  const validCommits = revList ? revList.split('\n').map((s) => s.trim().toLowerCase()).filter(Boolean) : [];
  return { head: resolvedHead, validCommits };
}

/**
 * Recovers significant decisions, optional formal models and `(implementer)` decision records
 * from git commits in `<base>..HEAD` and an optional review ledger, validating against current commits.
 */
export function recoverSignificantDecisions({ checkout = process.cwd(), base, ledgerPath } = {}) {
  if (!cleanStr(base)) {
    throw new Error('recover needs --base <ref>');
  }
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  const { head, validCommits } = readGitCommitContext({ checkout, base });

  const decisions = [];
  const models = [];
  const implementerDecisions = [];

  for (const sha of validCommits) {
    const message = git('log', '-1', '--format=%B', sha);
    const parsed = parseCommitMessage(message, sha);
    for (const decision of parsed.decisions) {
      upsertByKey(decisions, decision, decisionKey);
    }
    for (const model of parsed.models) {
      upsertByKey(models, model, modelKey);
    }
    implementerDecisions.push(...parsed.implementerDecisions);
  }

  const ledgerDecisions = [];
  if (ledgerPath) {
    const ledgerText = readFileSync(ledgerPath, 'utf8').replaceAll('\r\n', '\n');
    for (const line of ledgerText.split('\n')) {
      const m = /^-\s+(?:\*\*)?Reason(?:\*\*)?:(?:\*\*)?[ \t]+(.+)$/i.exec(line.trim());
      if (m && /\(implementer\)/i.test(m[1])) {
        ledgerDecisions.push(m[1].trim());
      }
    }
  }

  const validation = validateSignificantDecisions({ decisions, models, validCommits });
  return {
    ok: validation.ok,
    head,
    validCommits,
    decisions,
    models,
    implementerDecisions,
    ledgerDecisions,
    errors: validation.errors,
  };
}

function parseOptions(values) {
  const options = {};
  for (let i = 0; i < values.length; i += 2) {
    const name = values[i];
    const value = values[i + 1];
    if (!name?.startsWith('--') || value === undefined) {
      throw new Error(`Invalid argument near ${name ?? 'end of command'}`);
    }
    options[name.slice(2)] = value;
  }
  return options;
}

async function readTextInput(filePath) {
  if (filePath) return readFileSync(filePath, 'utf8');
  if (process.stdin.isTTY) return '';
  return text(process.stdin);
}

const USAGE = `Usage:
  significant-decisions.mjs recover  --base <ref> [--checkout <dir>] [--ledger <path>]
  significant-decisions.mjs render   --base <ref> [--checkout <dir>] [--head <sha>] [--input <payload.json>]
  significant-decisions.mjs upsert   --body <pr-body.md> --base <ref> [--output <pr-body.md>] [--checkout <dir>] [--head <sha>] [--input <payload.json>]
  significant-decisions.mjs validate --base <ref> [--body <pr-body.md>] [--checkout <dir>] [--head <sha>]
Pins are checked against git's <base>..HEAD only (--head merely asserts the checkout HEAD); payload head/validCommits are ignored.`;

const gitContextOptions = (options) => ({
  checkout: options.checkout || process.cwd(),
  base: options.base,
  head: options.head,
});

/** Replaces any payload-supplied pin context with the git-resolved one; entries need `--base`. */
function resolveCliPayload(payload, options) {
  const { head: _head, validCommits: _validCommits, ...entries } = payload ?? {};
  const hasEntries = (Array.isArray(entries.decisions) && entries.decisions.length > 0)
    || (Array.isArray(entries.models) && entries.models.length > 0);
  if (!hasEntries) return entries;
  const { validCommits } = readGitCommitContext(gitContextOptions(options));
  return { ...entries, validCommits };
}

export async function main(argv) {
  const [command, ...rest] = argv;
  const options = parseOptions(rest);
  if (cleanStr(options.head) && !cleanStr(options.base)) {
    throw new Error(`${MISSING_CONTEXT} (--head only asserts the checkout HEAD)`);
  }

  if (command === 'recover') {
    if (!cleanStr(options.base)) throw new Error('recover needs --base <ref>');
    const result = recoverSignificantDecisions({
      checkout: options.checkout || process.cwd(),
      base: options.base,
      ledgerPath: options.ledger,
    });
    if (!result.ok) throw new Error(JSON.stringify(result, null, 2));
    return JSON.stringify(result, null, 2);
  }

  if (command === 'render') {
    const raw = await readTextInput(options.input);
    if (!raw.trim()) throw new Error('render needs --input <payload.json> or JSON on stdin');
    const payload = resolveCliPayload(JSON.parse(raw), options);
    return renderSignificantDecisions(payload).trimEnd();
  }

  if (command === 'upsert') {
    if (!options.body) throw new Error('upsert needs --body <pr-body.md>');
    const body = readFileSync(options.body, 'utf8');
    const raw = await readTextInput(options.input);
    if (!raw.trim()) throw new Error('upsert needs --input <payload.json> or JSON on stdin');
    const payload = resolveCliPayload(JSON.parse(raw), options);
    const updated = upsertSignificantDecisions(body, payload);
    writeFileSync(options.output || options.body, updated, 'utf8');
    return updated.trimEnd();
  }

  if (command === 'validate') {
    const body = await readTextInput(options.body);
    const cliContext = cleanStr(options.base) ? readGitCommitContext(gitContextOptions(options)) : null;
    const result = validatePrSignificantDecisions(body, cliContext ?? {});
    if (result.present && !cliContext) {
      result.ok = false;
      result.errors.push(MISSING_CONTEXT);
    }
    if (!result.ok) throw new Error(JSON.stringify(result, null, 2));
    return JSON.stringify(result, null, 2);
  }

  throw new Error(USAGE);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (output) => {
      if (output !== '') console.log(output);
    },
    (error) => {
      console.error(error.message);
      process.exit(1);
    },
  );
}
