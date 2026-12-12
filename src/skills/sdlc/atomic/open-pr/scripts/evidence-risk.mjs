import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

function readReport(path) {
  return readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
}

function commit(report) {
  const header = report.split(/^## /m, 1)[0];
  const stamps = [...header.matchAll(/^Commit:[ \t]*(\S+)[ \t]*$/gm)];
  const sha = stamps[0]?.[1];
  if (stamps.length !== 1 || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(sha ?? '')) {
    throw new Error('malformed evidence: expected one full commit stamp');
  }
  return sha.toLowerCase();
}

function gaps(report, heading, { labels, statuses, off }) {
  const sections = report.split(/^## /m).filter((part) => part.startsWith(heading + '\n'));
  if (sections.length === 0 && heading === 'Evidence') return [];
  if (sections.length !== 1) throw new Error(`malformed evidence: expected one ${heading} section`);
  const lines = sections[0].split('\n').slice(1).map((line) => line.trim());
  const rows = lines.filter((line) => line.startsWith('|'));
  if (rows.length === 0 && lines.includes(off)) return [];
  const results = rows.flatMap((row) => {
    const cells = row.slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|'));
    const [name, result, reason] = cells;
    if (cells.join('|') === `${labels}|Result|Where` || cells.every((cell) => /^:?-{3,}:?$/.test(cell))) return [];
    if (!row.endsWith('|') || cells.length !== 3 || !name || !statuses.includes(result) ||
        (result !== 'not user-visible' && !reason)) {
      throw new Error(`malformed evidence: invalid ${heading} row ${row}`);
    }
    return [{ name, result, reason }];
  });
  if (!results.length) throw new Error(`malformed evidence: missing ${heading} results`);
  return results.filter(({ result }) => result === 'gap').map(({ name, reason }) => `- ${name} — ${reason}`);
}

try {
  const { values: options } = parseArgs({
    options: { verification: { type: 'string' }, coverage: { type: 'string' } },
  });
  if (!options.verification) throw new Error('usage: evidence-risk.mjs --verification <report> [--coverage <report>]');
  const verification = readReport(options.verification);
  const coverage = options.coverage ? readReport(options.coverage) : '';
  if (options.coverage && commit(coverage) !== commit(verification)) {
    throw new Error('stale coverage: commit differs from verification');
  }
  const missing = gaps(verification, 'Evidence', {
    labels: 'Criterion', statuses: ['evidence', 'fail', 'gap', 'not user-visible'], off: 'Evidence: off',
  });
  if (options.coverage) missing.push(...gaps(coverage, 'Cross-repo', {
    labels: 'Contract', statuses: ['checked', 'fail', 'gap'], off: 'Cross-repo: none applicable',
  }));
  if (missing.length) console.log(['**🟥 Risk — required verification incomplete**', '', ...missing].join('\n'));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
