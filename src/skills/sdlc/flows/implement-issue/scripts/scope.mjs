#!/usr/bin/env node

// Reads the `## Repository scope` section of an issue, an epic PRD or area notes, and checks
// that a drafted or published item kept the roles and ADRs of the scope it was drafted from.

import { readFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = `usage:
  scope.mjs parse < <markdown>
  scope.mjs check --from <prd-or-notes> --to <issue> [--to <issue> ...] [--slice]`;

const ROLES = new Set(['target', 'dependency']);
/** The evidence sources a scope row may cite, as `<source>: <fact>`. */
export const SOURCES = ['registry', 'item', 'code', 'map', 'scope', 'decision'];
const EVIDENCE_SPLIT = new RegExp(`;\\s*(?=(?:${SOURCES.join('|')}):)`);
const EVIDENCE_ITEM = new RegExp(`^(${SOURCES.join('|')}):\\s*(.+)$`);
const ADR_ITEM = /^([^\s(),]+) \(([^()]+)\)$/;

/** Published Markdown: drop a backslash before punctuation. */
const unescape = (text) => text.replace(/\\([!-/:-@[-`{-~])/g, '$1');

function sectionLines(markdown) {
  const lines = markdown.replaceAll('\r\n', '\n').split('\n');
  const start = lines.findIndex((line) => /^##\s+Repository scope\s*$/.test(unescape(line)));
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^#{1,2}\s/.test(line));
  return end === -1 ? rest : rest.slice(0, end);
}

function cells(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => unescape(cell.trim()));
}

function parseEvidence(cell, repo) {
  const items = cell.split(EVIDENCE_SPLIT).map((part) => part.trim()).filter(Boolean);
  if (items.length === 0) throw new Error(`${repo}: a row needs at least one evidence item`);
  return items.map((item) => {
    const match = EVIDENCE_ITEM.exec(item);
    if (!match) throw new Error(`${repo}: evidence "${item}" names no source (${SOURCES.join(', ')})`);
    return { source: match[1], fact: match[2].trim() };
  });
}

function parseAdrs(cell, repo) {
  if (/^none$/i.test(cell)) return [];
  return cell.split(/,\s*/).map((item) => {
    const match = ADR_ITEM.exec(item.trim());
    if (!match) throw new Error(`${repo}: ADR cell "${cell}" is not "<id> (<owning repo>)", comma-separated, or none`);
    return { id: match[1], owner: match[2].trim() };
  });
}

/** Parses the `## Repository scope` section, or returns null when the Markdown has none. */
export function parseScope(markdown) {
  const lines = sectionLines(markdown);
  if (lines === null) return null;

  const homeLine = lines.map(unescape).find((line) => /^Home:/.test(line.trim()));
  if (!homeLine) throw new Error('Repository scope has no Home: line');
  const home = homeLine.trim().replace(/^Home:\s*/, '');

  const rows = lines.filter((line) => line.trim().startsWith('|'));
  const header = rows.length > 0 ? cells(rows[0]).map((cell) => cell.toLowerCase()) : [];
  if (header.join('|') !== 'repo|role|evidence|adrs') {
    throw new Error('Repository scope table needs the columns Repo | Role | Evidence | ADRs');
  }

  const repos = rows
    .slice(1)
    .filter((line) => !/^\|?(\s*:?-+:?\s*\|)+\s*:?-*:?\s*\|?$/.test(line.trim()))
    .map((line) => {
      const [name, role, evidence, adrs] = cells(line);
      if (!name) throw new Error(`row "${line.trim()}" names no repo`);
      if (!ROLES.has(role)) throw new Error(`${name}: unknown role "${role}" (target or dependency)`);
      return { name, role, evidence: parseEvidence(evidence ?? '', name), adrs: parseAdrs(adrs ?? '', name) };
    });

  return { home, repos };
}

const justified = (row, ...sources) => row.evidence.some(({ source }) => sources.includes(source));

/**
 * Compares the scope an item was drafted from with the scope of the items drafted from it. A row no
 * `to` kept is lost, unless `slice` says each `to` is one slice, which drops the repos it does not
 * touch. A kept row must keep its ADRs, and a changed role, or a new target, needs `scope:` or
 * `decision:` evidence. A new dependency is a fact and needs only its evidence.
 */
export function checkScope(from, tos, { slice = false } = {}) {
  const report = { noSection: [], lost: [], lostAdrs: [], roleChanges: [], added: [] };
  const fromRows = new Map((from.scope?.repos ?? []).map((row) => [row.name, row]));
  const kept = new Set();
  const seen = (list, entry) => list.some((other) => JSON.stringify(other) === JSON.stringify(entry));
  const push = (list, entry) => {
    if (!seen(list, entry)) list.push(entry);
  };

  for (const { path, scope } of tos) {
    if (scope === null) {
      if (from.scope !== null) report.noSection.push(path);
      continue;
    }
    for (const row of scope.repos) {
      const parent = fromRows.get(row.name);
      if (!parent) {
        push(report.added, { repo: row.name, role: row.role });
        if (row.role === 'target' && !justified(row, 'decision')) {
          push(report.roleChanges, { repo: row.name, from: 'unrelated', to: 'target' });
        }
        continue;
      }
      kept.add(row.name);
      if (parent.role !== row.role && !justified(row, 'scope', 'decision')) {
        push(report.roleChanges, { repo: row.name, from: parent.role, to: row.role });
      }
      for (const adr of parent.adrs) {
        if (!row.adrs.some(({ id, owner }) => id === adr.id && owner === adr.owner)) {
          push(report.lostAdrs, { repo: row.name, ...adr });
        }
      }
    }
  }
  if (!slice) report.lost = [...fromRows.keys()].filter((name) => !kept.has(name));
  return report;
}

const isClean = (report) =>
  ['noSection', 'lost', 'lostAdrs', 'roleChanges'].every((key) => report[key].length === 0);

function readScope(path) {
  try {
    return { path, scope: parseScope(readFileSync(path, 'utf8')) };
  } catch (error) {
    throw new Error(`${path}: ${error.message}`);
  }
}

function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      from: { type: 'string' },
      to: { type: 'string', multiple: true },
      slice: { type: 'boolean' },
    },
  });
  const command = positionals[0];

  try {
    if (command === 'parse') {
      console.log(JSON.stringify(parseScope(readFileSync(0, 'utf8')), null, 2));
    } else if (command === 'check') {
      if (!options.from || !options.to) throw new Error(USAGE);
      const report = checkScope(readScope(options.from), options.to.map(readScope), { slice: options.slice });
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = isClean(report) ? 0 : 1;
    } else {
      console.error(USAGE);
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
