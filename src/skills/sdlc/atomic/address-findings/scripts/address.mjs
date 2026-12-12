#!/usr/bin/env node

// The bookkeeping half of the address-findings skill: writes the implementer's two columns (Status and
// Reason) into a review ledger and refuses anything else. It never changes a verdict or a round, never
// touches a finding that is not open, and fails unless every open finding was given an outcome. The
// fixes themselves are made by the agent that runs the skill; nothing here edits code.
//
// The ledger format is review-change's (`<!-- katana:review-ledger:v1 -->`, one block per finding).

import { readFile, writeFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const LEDGER_MARKER = '<!-- katana:review-ledger:v1 -->';
export const OUTCOMES = ['fixed', 'answered', 'escalated'];
// The ledger's own outcome line, which review-change computes and a stage routes on. This skill ships
// without review-change, so the rule is repeated here; test/address-findings keeps the two equal.
export const LEDGER_OUTCOMES = ['accepted', 'revision needed', 'decision needed'];

const LABELS = [
  ['axis', 'Axis'],
  ['severity', 'Severity'],
  ['decisionNeeded', 'Decision needed'],
  ['location', 'Location'],
  ['summary', 'Summary'],
  ['evidence', 'Evidence'],
  ['status', 'Status'],
  ['reason', 'Reason'],
  ['verdict', 'Verdict'],
  ['round', 'Round'],
];

const oneLine = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

/** The ledger as a preamble and its blocks, each block a map from label to the text after it. */
export function parseBlocks(markdown) {
  const lines = markdown.split(/\r?\n/);
  if (!lines.some((line) => line.trim() === LEDGER_MARKER)) throw new Error('not a review ledger: marker missing');

  const blocks = [];
  for (const line of lines) {
    if (/^## /.test(line)) blocks.push({ id: line.slice(3).trim(), fields: new Map() });
    else if (blocks.length > 0 && line.trim() !== '') {
      const field = /^- ([^:]+):(.*)$/.exec(line);
      if (!field) throw new Error(`${blocks.at(-1).id}: "${line.trim()}" is not a field`);
      blocks.at(-1).fields.set(field[1].trim(), field[2].trim());
    }
  }

  const seen = new Set();
  for (const block of blocks) {
    if (block.id === '') throw new Error('a block has no ID');
    if (seen.has(block.id)) throw new Error(`${block.id}: appears twice`);
    seen.add(block.id);
    for (const [, label] of LABELS) {
      if (label !== 'Reason' && !block.fields.has(label)) throw new Error(`${block.id}: missing ${label}`);
    }
    const unknown = [...block.fields.keys()].find((label) => !LABELS.some(([, known]) => known === label));
    if (unknown !== undefined) throw new Error(`${block.id}: unknown field ${unknown}`);
  }
  assertOutcome(lines, blocks);
  return blocks;
}

/** `decision needed` when an open finding needs a decision, else `revision needed` when an open Important one remains, else `accepted`. */
export function outcomeOf(blocks) {
  const open = blocks.filter((block) => block.fields.get('Verdict') === 'open');
  if (open.some((block) => block.fields.get('Decision needed') === 'yes')) return 'decision needed';
  if (open.some((block) => block.fields.get('Severity') === 'Important')) return 'revision needed';
  return 'accepted';
}

/** Throws unless the ledger's outcome line, when it has one, agrees with its findings. */
function assertOutcome(lines, blocks) {
  const firstBlock = lines.findIndex((line) => /^## /.test(line));
  const preamble = firstBlock === -1 ? lines : lines.slice(0, firstBlock);
  const found = preamble.filter((line) => /^Outcome:/.test(line)).map((line) => line.slice('Outcome:'.length).trim());
  if (found.length > 1) throw new Error('Outcome appears twice');
  if (found.length === 0) return;
  if (!LEDGER_OUTCOMES.includes(found[0])) throw new Error(`Outcome must be one of ${LEDGER_OUTCOMES.join(', ')}`);
  const computed = outcomeOf(blocks);
  if (found[0] !== computed) throw new Error(`Outcome: ${found[0]} does not match the findings, which give ${computed}`);
}

function renderBlocks(blocks) {
  const rendered = blocks.map((block) =>
    [`## ${block.id}`, ...LABELS.map(([, label]) => `- ${label}: ${block.fields.get(label) ?? ''}`.trimEnd())].join('\n'),
  );
  return ['# Review ledger', LEDGER_MARKER, `Outcome: ${outcomeOf(blocks)}`, ...rendered].join('\n\n') + '\n';
}

/**
 * The ledger with each update written into its finding's Status and Reason. `updates` is a list of
 * `{ id, status, reason }`. Throws, naming the finding, unless every open finding got exactly one valid
 * update and no update names a finding that is not open.
 */
export function addressLedger(markdown, updates, settled = []) {
  const blocks = parseBlocks(markdown);
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const given = new Set();

  for (const update of updates) {
    const block = byId.get(update.id);
    if (!block) throw new Error(`${update.id}: not in the ledger`);
    if (given.has(update.id)) throw new Error(`${update.id}: given two outcomes`);
    given.add(update.id);
    if (block.fields.get('Verdict') !== 'open') throw new Error(`${update.id}: is not open, and only the reviewer closes a finding`);
    if (!OUTCOMES.includes(update.status)) throw new Error(`${update.id}: Status must be one of ${OUTCOMES.join(', ')}`);
    const reason = oneLine(update.reason);
    if (reason === '') throw new Error(`${update.id}: Reason must not be empty`);
    if (block.fields.get('Decision needed') === 'yes' && update.status !== 'escalated' && !settled.includes(update.id)) {
      throw new Error(`${update.id}: is decision-needed, so its Status must be escalated`);
    }
    if (update.status === 'fixed' && !/^[0-9a-f]{7,40}\b/i.test(reason)) {
      throw new Error(`${update.id}: a fixed finding's Reason must start with the fix commit`);
    }
    block.fields.set('Status', update.status);
    block.fields.set('Reason', reason);
  }

  const missing = blocks.filter((block) => block.fields.get('Verdict') === 'open' && !given.has(block.id));
  if (missing.length > 0) throw new Error(`${missing[0].id}: is open and was given no outcome`);
  return renderBlocks(blocks);
}

/** Throws unless `after` differs from `before` only in the Status and Reason of open findings. */
export function assertVerdictsUnchanged(before, after) {
  const was = parseBlocks(before);
  const now = parseBlocks(after);
  if (was.map((b) => b.id).join() !== now.map((b) => b.id).join()) throw new Error('the findings changed');
  was.forEach((block, i) => {
    for (const [, label] of LABELS) {
      if (label === 'Status' || label === 'Reason') continue;
      if (block.fields.get(label) !== now[i].fields.get(label)) throw new Error(`${block.id}: ${label} changed`);
    }
  });
}

const USAGE = `Usage:
  address.mjs validate --ledger <ledger.md>
      fail, naming the finding, unless the ledger parses
  address.mjs apply --ledger <ledger.md> --output <ledger.md> [--settled F2,F5] < updates.json
      read the updates as JSON on stdin; write the ledger with each update's Status and Reason set;
      fail unless every open finding has one`;

function parseOptions(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!args[i].startsWith('--') || args[i + 1] === undefined) throw new Error(USAGE);
    options[args[i].slice(2)] = args[i + 1];
  }
  return options;
}

export async function main(argv) {
  const [command, ...rest] = argv;
  const options = parseOptions(rest);
  if (command === 'validate') {
    if (!options.ledger) throw new Error(USAGE);
    const blocks = parseBlocks(await readFile(options.ledger, 'utf8'));
    return `ok: ${blocks.length} finding(s)`;
  }
  if (command !== 'apply' || !options.ledger || !options.output) throw new Error(USAGE);

  const before = await readFile(options.ledger, 'utf8');
  const settled = options.settled?.split(',') ?? [];
  if (settled.some((id) => !/^F\d+$/.test(id))) throw new Error('--settled needs comma-separated finding IDs');
  const after = addressLedger(before, JSON.parse(await text(process.stdin)), settled);
  assertVerdictsUnchanged(before, after);
  await writeFile(options.output, after);
  return `ok: ${options.output}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (output) => console.log(output),
    (error) => {
      console.error(error.message);
      process.exit(1);
    },
  );
}
