#!/usr/bin/env node

// The PR set of one work item across repos: one PR per changed repo of the verified build handoff,
// plus the home's map PR only when the map changed. Each entry carries the open-pr bindings that differ
// by repo (checkout, base, reference, footer) and the `## Work item` section every PR of the set
// shares: its siblings, the tested revisions and the combined outcome. One publication decision covers
// the whole set: withheld unless the route is `open-pr`, every member a draft on any evidence gap, and
// ready for review otherwise. Once a member's URL is known, its entry refreshes that PR at the head the
// round verified. Nothing here pushes or talks to a code host.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';

const USAGE = `usage:
  pr-set.mjs plan < <json: {item, title, route, handoff, references: {closing, related}, footer?,
                             targets: [{repo, worktree, base, branch, references?}], home?: {repo, worktree, base, branch, references?},
                             urls?: {<repo>: <url>}}>`;

/** Throws unless the worktree publishing a PR sits at the head the round verified: open-pr pushes its HEAD. */
function assertAt(repo, worktree, head) {
  let at;
  try {
    at = execFileSync('git', ['-C', worktree, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    throw new Error(`${repo}: ${worktree} is not a git checkout`);
  }
  if (at !== head) throw new Error(`${repo}: ${worktree} is at ${at}, not the verified head ${head}`);
}

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((cell) => cell.trim());

function rows(markdown, heading) {
  const section = markdown.replaceAll('\r\n', '\n').split(/^## /m).find((part) => part.startsWith(`${heading}\n`));
  if (section === undefined) return [];
  return section.split('\n').filter((line) => line.startsWith('|')).slice(2).map(cells);
}

/** The parts of a build handoff the PR set needs: each changed repo's base and head, the unchanged revisions and the map. */
export function readHandoff(markdown) {
  const changed = rows(markdown, 'Changed repos').map(([repo, base, head]) => ({ repo, base, head }));
  if (changed.length === 0) throw new Error('the handoff names no changed repo');
  const unchanged = rows(markdown, 'Unchanged repos').map(([repo, revision]) => ({ repo, revision }));
  const [map = null] = rows(markdown, 'Map').map(([repo, path, base, candidate]) => ({ repo, path, base, candidate }));
  return { changed, unchanged, map };
}

function workItemSection({ item, entries, unchanged, gaps, urls, self }) {
  const lines = ['## Work item', ''];
  if (entries.length > 1) {
    lines.push(`${item} ships as ${entries.length} PRs. Merging one does not close ${item}: close it once all have merged.`, '');
  }
  lines.push(`Combined outcome: ${gaps.length > 0 ? 'pass with evidence gaps' : 'pass'}`);
  if (gaps.length > 0) lines.push('', ...gaps.map((gap) => `- ${gap}`));
  lines.push('', '| Repo | PR | Branch | Base | Head |', '|---|---|---|---|---|');
  for (const entry of entries) {
    const name = `${entry.repo}${entry.home ? ' (map)' : ''}${entry.repo === self ? ' (this PR)' : ''}`;
    lines.push(`| ${name} | ${urls[entry.repo] ?? 'pending'} | ${entry.branch} | ${entry.baseSha} | ${entry.head} |`);
  }
  if (unchanged.length > 0) {
    const tested = unchanged.map(({ repo, revision }) => {
      const missing = /^unavailable: (.+)$/.exec(revision);
      return missing ? `${repo} unavailable (${missing[1]})` : `${repo}@${revision}`;
    });
    lines.push('', `Tested with unchanged: ${tested.join('; ')}`);
  }
  return `${lines.join('\n')}\n`;
}

/** The open-pr bindings of every PR of the item, or a thrown reason the item is not published. */
export function plan({ item, title, route, handoff, references = {}, footer = '', targets = [], home = null, urls = {} }) {
  if (!item || !title || !route || !handoff) throw new Error(USAGE);
  if (route.action !== 'open-pr') {
    const why = [...(route.failures ?? [])].join('; ') || 'no publishable route';
    throw new Error(`publication withheld for ${item}: ${route.action}: ${why}`);
  }
  const { changed, unchanged, map } = readHandoff(readFileSync(handoff, 'utf8'));
  const entries = changed.map(({ repo, base, head }) => {
    const target = targets.find((t) => t.repo === repo);
    if (!target) throw new Error(`${repo}: changed in the handoff but not among the targets`);
    return { ...target, baseSha: base, head };
  });
  if (map && map.base !== map.candidate) {
    if (!home) throw new Error('the map changed: pass the home branch to publish it');
    entries.push({ ...home, baseSha: map.base, head: map.candidate, home: true });
  }
  for (const entry of entries) assertAt(entry.repo, entry.worktree, entry.head);
  const single = entries.length === 1;
  const gaps = route.gaps ?? [];
  const draft = gaps.length > 0 || route.draft !== 'no' ? 'yes' : 'no';
  return {
    prs: entries.map((entry) => ({
      repo: entry.repo,
      checkout: entry.worktree,
      base: entry.base,
      branch: entry.branch,
      head: entry.head,
      title,
      draft,
      ...(urls[entry.repo] ? { pr: urls[entry.repo], 'expected-head': entry.head } : {}),
      reference: (single ? (entry.references ?? references).closing : (entry.references ?? references).related) ?? '',
      footer: single ? footer : '',
      related: workItemSection({ item, entries, unchanged, gaps, urls, self: entry.repo }),
    })),
  };
}

async function main() {
  const [command] = process.argv.slice(2);
  try {
    if (command !== 'plan') throw new Error(USAGE);
    console.log(JSON.stringify(plan(JSON.parse(await text(process.stdin))), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
