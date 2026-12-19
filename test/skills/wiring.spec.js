import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { describe, test } from 'node:test';

import {
  REPO_ROOT,
  SKILLS_ROOT,
  discoverSkills,
  parseUpstreamSkillSelections,
  frontmatterOf,
  sectionOf,
  skillMarkdownFiles,
} from '../helpers/skills.js';

const SKILLS = discoverSkills();
const SKILLS_BY_NAME = new Map(SKILLS.map((s) => [s.name, s]));
const ALL_DOCS = SKILLS.flatMap(({ name, dir }) =>
  skillMarkdownFiles(dir).map(({ file, text }) => ({ skillName: name, file, text })),
);
const SETUP_DIR = join(SKILLS_ROOT, 'setup-katana-skills');

// ---------------------------------------------------------------------------
// 1. Flow & skill requirement parsing vs setup-katana-skills transitive picks
// ---------------------------------------------------------------------------

/**
 * Extracts required katana skill names from a skill's `## Requirements` section.
 * Ignores optional bullets ("When installed:") and non-bullet prose paragraphs.
 */
export function parseRequiredSkills(skillMd, knownSkillNames, selfName) {
  return requirementBullets(skillMd, knownSkillNames, selfName, (bullet) =>
    !/\bwhen installed\b/i.test(bullet) && !FACTORY_ONLY.test(bullet) && !GITHUB_ONLY.test(bullet));
}

/** A `## Requirements` bullet that applies only in a factory repo opens with `**In a factory repo`. */
const FACTORY_ONLY = /^\s*[-*] \*\*In a factory repo\b/;

/** A `## Requirements` bullet that applies only when `origin` is on GitHub opens with `**On GitHub`. */
const GITHUB_ONLY = /^\s*[-*] \*\*On GitHub\b/;

/** Extracts the katana skills a skill requires only on GitHub (bullets opening `**On GitHub`). */
export function parseGithubRequiredSkills(skillMd, knownSkillNames, selfName) {
  return requirementBullets(skillMd, knownSkillNames, selfName, (bullet) => GITHUB_ONLY.test(bullet));
}

/** Extracts the katana skills a skill requires only in a factory repo (bullets opening `**In a factory repo`). */
export function parseFactoryRequiredSkills(skillMd, knownSkillNames, selfName) {
  return requirementBullets(skillMd, knownSkillNames, selfName, (bullet) => FACTORY_ONLY.test(bullet));
}

function requirementBullets(skillMd, knownSkillNames, selfName, keep) {
  const req = sectionOf(skillMd, 'Requirements');
  if (!req) return [];

  const required = new Set();
  const lines = req.split(/\r?\n/);
  let currentBullet = null;

  const flush = () => {
    if (!currentBullet) return;
    if (keep(currentBullet)) {
      for (const [, token] of currentBullet.matchAll(/`([a-z0-9-]+)`/g)) {
        if (knownSkillNames.has(token) && token !== selfName) required.add(token);
      }
    }
    currentBullet = null;
  };

  for (const line of lines) {
    if (/^\s*[-*] /.test(line)) {
      flush();
      currentBullet = line;
    } else if (currentBullet !== null && /^\s+\S/.test(line)) {
      currentBullet += ` ${line.trim()}`;
    } else if (line.trim() === '') {
      flush();
    }
  }
  flush();

  return [...required].sort();
}

/**
 * Parses `setup-katana-skills/skills.md`'s `## What a pick brings with it` section into
 * an adjacency map `Map<skillName, Set<pickedSkillName>>`.
 */
export function parsePickGraph(skillsMd, knownSkillNames, { factory = false, github = false } = {}) {
  const body = sectionOf(skillsMd, 'What a pick brings with it');
  assert.ok(body, 'setup-katana-skills/skills.md has no "## What a pick brings with it" section');

  const graph = new Map();
  const flat = body.replace(/\s+/g, ' ');
  for (const [, condition, sourcesText, targetsText] of flat.matchAll(/(In a factory repo, |On GitHub, )?[Pp]icking\s+([^.;]+?)\s+also picks\s+([^.;]+)/g)) {
    if (condition === 'In a factory repo, ' && !factory) continue;
    if (condition === 'On GitHub, ' && !github) continue;
    const sources = [...sourcesText.matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]).filter((n) => knownSkillNames.has(n));
    const targets = [...targetsText.matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]).filter((n) => knownSkillNames.has(n));
    for (const source of sources) {
      if (!graph.has(source)) graph.set(source, new Set());
      for (const target of targets) graph.get(source).add(target);
    }
  }
  return graph;
}

/** Computes the transitive closure of skills installed when `root` is picked. */
export function transitivePicks(graph, root) {
  const visited = new Set([root]);
  const queue = [root];
  while (queue.length > 0) {
    const current = queue.shift();
    for (const next of graph.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited;
}

/** Returns `<skill> -> <missing requirement>` pairs where picking `<skill>` does not transitively cover `<req>`. */
export function findMissingTransitivePicks(requirementsBySkill, pickGraph) {
  const missing = [];
  for (const [skillName, required] of [...requirementsBySkill.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const covered = transitivePicks(pickGraph, skillName);
    for (const req of required) {
      if (!covered.has(req)) missing.push(`${skillName} -> ${req}`);
    }
  }
  return missing;
}

/** Returns `<name> (<path>)` entries in `setup-katana-skills/skills.md` that do not match an existing published skill. */
export function findOrphanedSkillTableRows(skillsMd, publishedByName) {
  const orphans = [];
  for (const [, name, relPath] of skillsMd.matchAll(/^\| `([a-z0-9-]+)` \| `([^`]+)` \|/gm)) {
    const skill = publishedByName.get(name);
    if (!skill || skill.relPath !== relPath) orphans.push(`${name} (${relPath})`);
  }
  return orphans;
}

// ---------------------------------------------------------------------------
// 2. Upstream union pins in root apm.yml
// ---------------------------------------------------------------------------

/**
 * Checks that for every upstream repo declared in root `apm.yml` or in multiple published skills' `apm.yml` files,
 * the root manifest's `skills:` list holds the union of every published skill's `skills:` paths for that repo.
 */
export function findMissingUpstreamUnionPaths(rootApmYml, skillManifests) {
  const rootSelections = parseUpstreamSkillSelections(rootApmYml);
  const byRepo = new Map();

  for (const { name, text } of skillManifests) {
    const perSkill = parseUpstreamSkillSelections(text);
    for (const [repo, paths] of perSkill) {
      if (!byRepo.has(repo)) byRepo.set(repo, { declarers: new Set(), paths: new Set() });
      byRepo.get(repo).declarers.add(name);
      for (const p of paths) byRepo.get(repo).paths.add(p);
    }
  }

  const missing = [];
  for (const [repo, { declarers, paths }] of byRepo) {
    // Only repos appearing in root apm.yml or split across >1 published skill need a root union entry.
    if (!rootSelections.has(repo) && declarers.size < 2) continue;
    const rootPaths = rootSelections.get(repo) ?? new Set();
    for (const p of [...paths].sort()) {
      if (!rootPaths.has(p)) missing.push(`${repo}: ${p}`);
    }
  }
  return missing;
}

// ---------------------------------------------------------------------------
// 2b. Verification pack location passed from flows to the atomic skills that take it
// ---------------------------------------------------------------------------

/** Names of the skills whose `## Inputs` declare the input `input`. */
export function inputTakingSkills(skills, input) {
  const names = new Set();
  for (const { name, text } of skills) {
    if ((sectionOf(text, 'Inputs') ?? '').includes(`**\`${input}\`**`)) names.add(name);
  }
  return names;
}

/** Names of the skills whose `## Inputs` declare a `verification-map` input. */
export function packTakingSkills(skills) {
  return inputTakingSkills(skills, 'verification-map');
}

/** The argument text of every explicit `Run \`<skill>\` (...)` or `Run \`<skill>\` with ...` call in `text`. */
function explicitCallArgs(text, skill) {
  const flat = text.replace(/\s+/g, ' ');
  const call = new RegExp(`\\b[Rr]un \`${skill}\`(?: \\(((?:[^()]|\\([^()]*\\))*)\\)| with ((?:(?!\\. ).)*))`, 'g');
  return [...flat.matchAll(call)].map((match) => match[1] ?? match[2] ?? '');
}

/**
 * For each flow that requires a pack-taking skill, returns one problem per missing link:
 * `<flow>: no verification-map binding` when no paragraph of its docs binds `verification-map` to the
 * `Verification:` line, and `<flow> -> <skill>: <file> omits verification-map` for every explicit
 * invocation (`Run \`<skill>\` (...)` or `Run \`<skill>\` with ...`) that lists inputs without it.
 */
export function findMissingVerificationMapWiring(flows, packTaking) {
  const problems = [];
  for (const { name, required, docs } of flows) {
    const takers = required.filter((skill) => packTaking.has(skill));
    if (takers.length === 0) continue;
    const paragraphs = docs.flatMap(({ text }) => text.split(/\n\s*\n/));
    if (!paragraphs.some((p) => p.includes('`verification-map`') && p.includes('`Verification:`'))) {
      problems.push(`${name}: no verification-map binding`);
    }
    for (const { file, text } of docs) {
      for (const skill of takers) {
        for (const args of explicitCallArgs(text, skill)) {
          if (!args.includes('`verification-map`')) problems.push(`${name} -> ${skill}: ${file} omits verification-map`);
        }
      }
    }
  }
  return problems.sort();
}

// ---------------------------------------------------------------------------
// 2c. Workspace bindings passed from flows to the atomic skills that take them
// ---------------------------------------------------------------------------

/**
 * For each flow that requires a skill taking `workspace`, returns one problem per missing link:
 * `<flow>: does not require resolve-workspace in a factory repo` when no factory-only requirement names it,
 * `<flow>: requires resolve-workspace outside a factory repo` when a single-repo run would stop without it,
 * `<flow>: no workspace binding` when no paragraph binds `workspace` to what `resolve-workspace` returned,
 * `<flow>: resolve-workspace decision needed is not routed` when no paragraph says what happens when the
 * resolver ends `decision needed`, and `<flow> -> <skill>: <file> omits workspace` for each explicit call
 * that lists inputs without it.
 */
export function findMissingWorkspaceWiring(flows, workspaceTaking) {
  const problems = [];
  for (const { name, required, factoryRequired = [], docs } of flows) {
    const takers = required.filter((skill) => workspaceTaking.has(skill));
    if (takers.length === 0) continue;
    if (required.includes('resolve-workspace')) problems.push(`${name}: requires resolve-workspace outside a factory repo`);
    if (!factoryRequired.includes('resolve-workspace')) problems.push(`${name}: does not require resolve-workspace in a factory repo`);
    const paragraphs = docs.flatMap(({ text }) => text.split(/\n\s*\n/));
    const about = (...needles) => paragraphs.some((p) => needles.every((needle) => p.includes(needle)));
    if (!about('`workspace`', '`resolve-workspace`')) problems.push(`${name}: no workspace binding`);
    if (!about('`resolve-workspace`', 'decision needed')) {
      problems.push(`${name}: resolve-workspace decision needed is not routed`);
    }
    for (const { file, text } of docs) {
      for (const skill of takers) {
        for (const args of explicitCallArgs(text, skill)) {
          if (!args.includes('`workspace`')) problems.push(`${name} -> ${skill}: ${file} omits workspace`);
        }
      }
    }
  }
  return problems.sort();
}

// ---------------------------------------------------------------------------
// 3. Documented script CLI invocations vs actual script parsers
// ---------------------------------------------------------------------------

/**
 * Extracts accepted subcommands (or null if positional-only), parser-wide `--<flag>` set,
 * and per-subcommand `--<flag>` sets (derived from `USAGE` entries intersected with the real parser's flags).
 */
export function parseScriptInterface(scriptPath, source = readFileSync(scriptPath, 'utf8')) {
  if (scriptPath.endsWith('.sh')) {
    const flags = new Set([...source.matchAll(/(--[a-z][a-z0-9-]*)\s*\)/g)].map((m) => m[1]));
    return { commands: null, flags, commandFlags: new Map() };
  }

  const commands = new Set(
    [...source.matchAll(/(?<!\btypeof\s+)\bcommand\s*[!=]==?\s*['"]([a-z][a-z0-9-]*)['"]/g)].map((m) => m[1]),
  );

  const flags = new Set([
    ...[...source.matchAll(/\boptions\.([a-zA-Z0-9_]+)/g)].map((m) => `--${m[1]}`),
    ...[...source.matchAll(/\boptions\[\s*['"]([a-z0-9-]+)['"]\s*\]/g)].map((m) => `--${m[1]}`),
    ...[...source.matchAll(/\byesOrNo\(\s*options\s*,\s*['"]([a-z0-9-]+)['"]/g)].map((m) => `--${m[1]}`),
    ...[...source.matchAll(/\bOPTIONS\s*=\s*\[([^\]]+)\]/g)].flatMap((m) =>
      [...m[1].matchAll(/['"]([a-z0-9-]+)['"]/g)].map((x) => `--${x[1]}`),
    ),
  ]);

  // Extract per-subcommand accepted and required flag sets from `USAGE = \`...\`` (or `'...'`)
  // intersected with real parser flags so a flag valid only on subcommand A is rejected on B, and
  // omitting a required flag from an executable `node <...>/scripts/<script>.mjs ...` command fails.
  const commandFlags = new Map();
  const commandRequiredFlagSets = new Map();
  const requiredFlagSets = [];
  const stripOptional = (segment) => {
    let out = segment;
    while (/\[[^[\]]*\]/.test(out)) out = out.replace(/\[[^[\]]*\]/g, ' ');
    return out;
  };
  const extractRequired = (segment) => {
    const syntax = segment.trim().split(/\s{3,}/)[0];
    return new Set([...stripOptional(syntax).matchAll(/(--[a-z][a-z0-9-]*)/g)].map((m) => m[1]).filter((f) => flags.has(f)));
  };
  const usageMatch = source.match(/\bUSAGE\s*=\s*(?:`([\s\S]*?)`|'([^']*)')/);
  if (usageMatch) {
    const usageText = usageMatch[1] ?? usageMatch[2] ?? '';
    let activeCommand = null;
    let activeRequired = null;
    for (const line of usageText.split(/\r?\n/)) {
      const cmdLine = commands.size > 0 ? line.match(/[a-z0-9._-]+\.mjs\s+([a-z][a-z0-9-]*)\b(.*)/) : null;
      const plainLine = commands.size === 0 ? line.match(/[a-z0-9._-]+\.mjs\s+(.*)/) : null;
      if (cmdLine && commands.has(cmdLine[1])) {
        activeCommand = cmdLine[1];
        if (!commandFlags.has(activeCommand)) commandFlags.set(activeCommand, new Set());
        if (!commandRequiredFlagSets.has(activeCommand)) commandRequiredFlagSets.set(activeCommand, []);
        for (const [, flag] of cmdLine[2].matchAll(/(--[a-z][a-z0-9-]*)/g)) {
          if (flags.has(flag)) commandFlags.get(activeCommand).add(flag);
        }
        activeRequired = extractRequired(cmdLine[2]);
        commandRequiredFlagSets.get(activeCommand).push(activeRequired);
      } else if (plainLine) {
        activeCommand = null;
        activeRequired = extractRequired(plainLine[1]);
        requiredFlagSets.push(activeRequired);
      } else if (activeCommand && /^\s+\[?--/.test(line)) {
        for (const [, flag] of line.matchAll(/(--[a-z][a-z0-9-]*)/g)) {
          if (flags.has(flag)) commandFlags.get(activeCommand).add(flag);
        }
        if (activeRequired && /^\s+\[?--[a-z][a-z0-9-]*\s+[<[]/.test(line)) {
          for (const flag of extractRequired(line)) activeRequired.add(flag);
        }
      } else if (activeRequired && /^\s+\[?--[a-z][a-z0-9-]*\s+[<[]/.test(line)) {
        for (const flag of extractRequired(line)) activeRequired.add(flag);
      } else if (line.trim() === '' || /^\s{10,}\S/.test(line)) {
        activeCommand = null;
        activeRequired = null;
      }
    }
  }

  return {
    commands: commands.size > 0 ? commands : null,
    flags,
    commandFlags,
    requiredFlagSets,
    commandRequiredFlagSets,
  };
}

/**
 * Extracts documented script command invocations (`<...>/scripts/<file> ...`) from Markdown,
 * joining backslash-continued shell lines.
 */
export function extractScriptInvocations(markdown, currentSkillName) {
  // Join shell line continuations (`\` at end of line) before scanning.
  const joined = markdown.replace(/\\\r?\n[ \t]*/g, ' ');
  const invocations = [];

  for (const match of joined.matchAll(
    /(node\s+)?(?:<([a-z0-9-]+)(?:\s+dir)?>|([a-z0-9-]+))\/scripts\/([a-z0-9._-]+\.(?:mjs|sh))([^\n`]*)/g,
  )) {
    const [, hasNode, placeholderDir, literalDir, scriptFile, rawArgs] = match;
    const ownerSkill = placeholderDir === 'skill-dir' ? currentSkillName : (placeholderDir ?? literalDir);
    // Strip trailing heredocs, redirects, quotes, or prose after punctuation like `;` or `),`
    const argText = rawArgs
      .replace(/<<.*$/, '')
      .replace(/[;,)].*$/, '')
      .trim();

    const tokens = argText.match(/--[a-z][a-z0-9-]*|"[^"]*"|'[^']*'|<[^>]+>|\S+/g) ?? [];
    const firstToken = tokens[0];
    const subcommand =
      firstToken && /^[a-z][a-z0-9-]*$/.test(firstToken) && !firstToken.startsWith('-') ? firstToken : null;
    const flags = [...new Set([...argText.matchAll(/(--[a-z][a-z0-9-]*)/g)].map((m) => m[1]))];

    invocations.push({
      ownerSkill,
      scriptFile,
      subcommand,
      flags,
      hasNode: Boolean(hasNode),
      hasArgs: tokens.length > 0,
      raw: match[0].trim(),
    });
  }

  return invocations;
}

/** Validates every documented script invocation against the target script's existence and parsed CLI interface. */
export function findScriptFlagMismatches(docs, resolveScript, readSource = (p) => readFileSync(p, 'utf8')) {
  const problems = [];
  for (const { skillName, file, text } of docs) {
    for (const inv of extractScriptInvocations(text, skillName)) {
      const scriptPath = resolveScript(inv.ownerSkill, inv.scriptFile);
      if (!scriptPath) {
        problems.push(`${skillName}/${file}: script ${inv.ownerSkill}/scripts/${inv.scriptFile} does not exist`);
        continue;
      }
      const iface = parseScriptInterface(scriptPath, readSource(scriptPath));
      if (iface.commands && inv.subcommand && !iface.commands.has(inv.subcommand)) {
        problems.push(
          `${skillName}/${file}: ${inv.scriptFile} does not accept subcommand "${inv.subcommand}" (accepted: ${[...iface.commands].join(', ')})`,
        );
      } else if (iface.commands && inv.hasNode && inv.hasArgs && !inv.subcommand) {
        problems.push(
          `${skillName}/${file}: ${inv.scriptFile} requires a subcommand (accepted: ${[...iface.commands].join(', ')})`,
        );
      }
      const acceptedFlags =
        inv.subcommand && iface.commandFlags.has(inv.subcommand)
          ? iface.commandFlags.get(inv.subcommand)
          : iface.flags;
      for (const flag of inv.flags) {
        if (!acceptedFlags.has(flag)) {
          const scope = inv.subcommand ? `${inv.scriptFile} ${inv.subcommand}` : inv.scriptFile;
          problems.push(
            `${skillName}/${file}: ${scope} does not accept flag "${flag}" (accepted: ${[...acceptedFlags].join(', ') || 'none'})`,
          );
        }
      }
      if (inv.hasNode && inv.hasArgs && (!iface.commands || (inv.subcommand && iface.commands.has(inv.subcommand)))) {
        const requiredForms = inv.subcommand
          ? (iface.commandRequiredFlagSets?.get(inv.subcommand) ?? [])
          : (iface.requiredFlagSets ?? []);
        if (requiredForms.length > 0 && !requiredForms.some((reqSet) => [...reqSet].every((f) => inv.flags.includes(f)))) {
          const scope = inv.subcommand ? `${inv.scriptFile} ${inv.subcommand}` : inv.scriptFile;
          const missing = requiredForms
            .map((reqSet) => [...reqSet].filter((f) => !inv.flags.includes(f)).join(' '))
            .join(' or ');
          problems.push(`${skillName}/${file}: ${scope} is missing required flag(s): ${missing}`);
        }
      }
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// 4. Relative links under flat deployment
// ---------------------------------------------------------------------------

/**
 * Checks that every relative Markdown link in `docs` resolves to an existing file under apm's
 * flat deployment layout (`<deployed>/<skill-name>/<file>`). Ignores external URLs, anchor-only
 * links, fenced code blocks, and template placeholders (`%%...%%`, `<...>`).
 */
export function findBrokenFlatLinks(docs, fileExistsInSkill) {
  const broken = [];
  for (const { skillName, file, text } of docs) {
    const withoutFences = text.replace(/```[\s\S]*?```/g, '');
    for (const [, rawHref] of withoutFences.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const href = rawHref.split('#')[0];
      if (!href || /^(?:https?:|mailto:|tel:)/.test(href)) continue;
      if (/^%%.*%%$/.test(href) || /^<.*>$/.test(href)) continue;

      const normalized = posix.normalize(posix.join('/', skillName, posix.dirname(file), href));
      const segments = normalized.replace(/^\//, '').split('/');
      const targetSkill = segments[0];
      const targetRel = segments.slice(1).join('/');

      if (!targetSkill || !targetRel || !fileExistsInSkill(targetSkill, targetRel)) {
        broken.push(`${skillName}/${file} -> ${rawHref} (resolves to ${targetSkill}/${targetRel})`);
      }
    }
  }
  return broken;
}

// ---------------------------------------------------------------------------
// 5. Merged and retired skills
// ---------------------------------------------------------------------------

/**
 * Parses `migrations.md`'s `## Merged and retired skills` table: one row per old path, `| \`<old path>\` | <what
 * replaces it> |`, naming each replacement in backticks (a `<path>` it merged into, or the skills it folded into).
 */
export function parseRetiredSkills(migrationsMd) {
  const body = sectionOf(migrationsMd, 'Merged and retired skills') ?? '';
  return [...body.matchAll(/^\| `([^`]+)` \| (.+) \|$/gm)].map(([, from, now]) => ({
    from,
    name: posix.basename(from),
    replacements: [...now.matchAll(/`([^`]+)`/g)].map(([, token]) => posix.basename(token)),
  }));
}

/** Returns `<file>: <name>` for each skill document that still names a retired skill in backticks. */
export function findRetiredSkillMentions(docs, retiredNames) {
  const mentions = [];
  for (const { skillName, file, text } of docs) {
    for (const name of retiredNames) {
      if (new RegExp(`\`${name}\``).test(text)) mentions.push(`${skillName}/${file}: ${name}`);
    }
  }
  return mentions;
}

// ---------------------------------------------------------------------------
// Unit tests on the dynamic wiring checkers themselves
// ---------------------------------------------------------------------------

describe('wiring checker unit tests', () => {
  test('parseRequiredSkills extracts katana skills and ignores When installed optional bullets', () => {
    const known = new Set(['flow-a', 'atomic-x', 'atomic-y', 'opt-z', 'opt-w']);
    const md = [
      '# Flow A',
      '',
      '## Requirements',
      '',
      '- **`atomic-x` and `atomic-y`**, required steps.',
      '- **When installed:** `opt-z` for extras.',
      '- **`opt-w`**, when installed, formats output.',
      '',
      'Prose mentioning `opt-z` outside bullets.',
    ].join('\n');

    assert.deepEqual(parseRequiredSkills(md, known, 'flow-a'), ['atomic-x', 'atomic-y']);
  });

  test('a requirement that applies only in a factory repo is read apart from the unconditional ones', () => {
    const known = new Set(['flow-a', 'atomic-x', 'atomic-w']);
    const md = [
      '## Requirements',
      '',
      '- **`atomic-x`**, required steps.',
      '- **In a factory repo** (its `AGENTS.md` carries the marker): `atomic-w`, checked the same way.',
      '  Without the marker the run goes on without it.',
    ].join('\n');

    assert.deepEqual(parseRequiredSkills(md, known, 'flow-a'), ['atomic-x']);
    assert.deepEqual(parseFactoryRequiredSkills(md, known, 'flow-a'), ['atomic-w']);
  });

  test('findMissingVerificationMapWiring flags flows that drop the pack location', () => {
    const packTaking = packTakingSkills([
      { name: 'atomic-x', text: '## Inputs\n\n- **`verification-map`** (optional): pack path.\n\n## Outputs\n' },
      { name: 'atomic-y', text: '## Inputs\n\n- **`item`** (required).\n\n## Outputs\n\nMentions `verification-map`.\n' },
    ]);
    assert.deepEqual([...packTaking], ['atomic-x']);

    const bound = 'Shared values: `verification-map` (the `Verification:` line, when set and not `none`).';
    const flows = [
      { name: 'wired', required: ['atomic-x'], docs: [{ file: 'SKILL.md', text: `${bound}\n\nRun \`atomic-x\` (\`item\`, \`verification-map\`).\nRun \`atomic-x\` with \`item\`,\n\`verification-map\` when set. Next.` }] },
      { name: 'unbound', required: ['atomic-x'], docs: [{ file: 'SKILL.md', text: 'Run `atomic-x`, then go on.' }] },
      { name: 'dropped', required: ['atomic-x', 'atomic-y'], docs: [{ file: 'SKILL.md', text: bound }, { file: 'more.md', text: 'Run `atomic-x` (`item`=card (the epic), `decisions`) and route.\nRun `atomic-y` (`item`).' }] },
      { name: 'unrelated', required: ['atomic-y'], docs: [{ file: 'SKILL.md', text: 'Run `atomic-y` (`item`).' }] },
    ];

    assert.deepEqual(findMissingVerificationMapWiring(flows, packTaking), [
      'dropped -> atomic-x: more.md omits verification-map',
      'unbound: no verification-map binding',
    ]);
  });

  test('findMissingWorkspaceWiring flags flows that drop the workspace or leave its decision unrouted', () => {
    const taking = inputTakingSkills(
      [
        { name: 'atomic-x', text: '## Inputs\n\n- **`workspace`** (optional): bindings.\n\n## Outputs\n' },
        { name: 'atomic-y', text: '## Inputs\n\n- **`item`** (required).\n\n## Outputs\n\nMentions `workspace`.\n' },
      ],
      'workspace',
    );
    assert.deepEqual([...taking], ['atomic-x']);

    const bound =
      'Shared values: `workspace` (what `resolve-workspace` returned). On its decision needed, ask the person.';
    const factory = ['resolve-workspace'];
    const flows = [
      { name: 'wired', required: ['atomic-x'], factoryRequired: factory, docs: [{ file: 'SKILL.md', text: `${bound}\n\nRun \`atomic-x\` (\`item\`, \`workspace\`).` }] },
      { name: 'unbound', required: ['atomic-x'], factoryRequired: [], docs: [{ file: 'SKILL.md', text: 'Run `atomic-x`, then go on.' }] },
      { name: 'unrouted', required: ['atomic-x'], factoryRequired: factory, docs: [{ file: 'SKILL.md', text: 'Bind `workspace` from `resolve-workspace`.' }] },
      { name: 'dropped', required: ['atomic-x'], factoryRequired: factory, docs: [{ file: 'SKILL.md', text: bound }, { file: 'more.md', text: 'Run `atomic-x` with `item` and `decisions`. Next.' }] },
      { name: 'always', required: ['atomic-x', 'resolve-workspace'], factoryRequired: factory, docs: [{ file: 'SKILL.md', text: `${bound}` }] },
      { name: 'unrelated', required: ['atomic-y'], factoryRequired: [], docs: [{ file: 'SKILL.md', text: 'Run `atomic-y` (`item`).' }] },
    ];

    assert.deepEqual(findMissingWorkspaceWiring(flows, taking), [
      'always: requires resolve-workspace outside a factory repo',
      'dropped -> atomic-x: more.md omits workspace',
      'unbound: does not require resolve-workspace in a factory repo',
      'unbound: no workspace binding',
      'unbound: resolve-workspace decision needed is not routed',
      'unrouted: resolve-workspace decision needed is not routed',
    ]);
  });

  test('findMissingTransitivePicks resolves transitive edges and flags uncovered requirements', () => {
    const known = new Set(['flow-a', 'atomic-x', 'atomic-y', 'atomic-z']);
    const skillsMd = [
      '## What a pick brings with it',
      '',
      'Picking `flow-a` also picks `atomic-x`. Picking `atomic-x` also picks `atomic-y`.',
    ].join('\n');

    const graph = parsePickGraph(skillsMd, known);
    const reqs = new Map([['flow-a', ['atomic-x', 'atomic-y', 'atomic-z']]]);
    assert.deepEqual(findMissingTransitivePicks(reqs, graph), ['flow-a -> atomic-z']);
  });

  test('a pick that applies only in a factory repo joins the graph only for a factory repo', () => {
    const known = new Set(['flow-a', 'atomic-x', 'atomic-w']);
    const skillsMd = [
      '## What a pick brings with it',
      '',
      'Picking `flow-a` also picks `atomic-x`. In a factory repo, picking `flow-a` also picks `atomic-w`.',
    ].join('\n');

    assert.deepEqual([...transitivePicks(parsePickGraph(skillsMd, known), 'flow-a')].sort(), ['atomic-x', 'flow-a']);
    assert.deepEqual(
      [...transitivePicks(parsePickGraph(skillsMd, known, { factory: true }), 'flow-a')].sort(),
      ['atomic-w', 'atomic-x', 'flow-a'],
    );
  });

  test('a pick that applies only on GitHub joins the graph only for a GitHub origin', () => {
    const known = new Set(['flow-a', 'atomic-x', 'atomic-g']);
    const skillsMd = [
      '## What a pick brings with it',
      '',
      'Picking `flow-a` also picks `atomic-x`. On GitHub, picking `flow-a` also picks `atomic-g`.',
    ].join('\n');

    assert.deepEqual([...transitivePicks(parsePickGraph(skillsMd, known), 'flow-a')].sort(), ['atomic-x', 'flow-a']);
    assert.deepEqual(
      [...transitivePicks(parsePickGraph(skillsMd, known, { github: true }), 'flow-a')].sort(),
      ['atomic-g', 'atomic-x', 'flow-a'],
    );
  });

  test('a requirement that applies only on GitHub is read apart from the unconditional ones', () => {
    const known = new Set(['flow-a', 'atomic-x', 'atomic-g']);
    const skillMd = [
      '## Requirements',
      '',
      '- **`atomic-x`**, required steps.',
      '- **On GitHub**: **`atomic-g`**, checked before the first push.',
    ].join('\n');
    assert.deepEqual(parseRequiredSkills(skillMd, known, 'flow-a'), ['atomic-x']);
    assert.deepEqual(parseGithubRequiredSkills(skillMd, known, 'flow-a'), ['atomic-g']);
  });

  test('findOrphanedSkillTableRows flags rows whose skill was removed or moved', () => {
    const md = [
      '| Skill | `<path>` | Wiring it needs | Available when |',
      '|---|---|---|---|',
      '| `draft-design` | `sdlc/atomic/draft-design` | none | always |',
      '| `triage-design` | `sdlc/atomic/triage-design` | none | always |',
      '| `draft-design` | `sdlc/flows/draft-design` | none | always |',
    ].join('\n');
    const published = new Map([['draft-design', { relPath: 'sdlc/atomic/draft-design' }]]);
    assert.deepEqual(findOrphanedSkillTableRows(md, published), [
      'triage-design (sdlc/atomic/triage-design)',
      'draft-design (sdlc/flows/draft-design)',
    ]);
  });

  test('findMissingUpstreamUnionPaths flags an upstream skill path missing from root apm.yml', () => {
    const root = [
      'devDependencies:',
      '  apm:',
      '    - git: owner/upstream',
      '      ref: "^1.0.0"',
      '      skills:',
      '        # comment inside skills list',
      '        - cat/one',
    ].join('\n');
    const skillManifests = [
      {
        name: 'skill-a',
        text: 'dependencies:\n  apm:\n    - git: owner/upstream\n      ref: "^1.0.0"\n      skills:\n        - cat/one\n        - cat/two\n',
      },
    ];
    assert.deepEqual(findMissingUpstreamUnionPaths(root, skillManifests), ['owner/upstream: cat/two']);
  });

  test('findScriptFlagMismatches catches unknown flags, wrong-subcommand flags, missing required flags, unknown subcommands, and missing scripts', () => {
    const fakeScript = [
      'const USAGE = `Usage:',
      '  tool.mjs run   --input <file> [--extra <v>]',
      '  tool.mjs stamp --report <r> --commit <sha>',
      '  tool.mjs stamp --report <r> --handoff <h>`;',
      "if (command === 'run') {",
      '  const x = options.input; const e = options.extra;',
      '}',
      "if (command === 'stamp') {",
      '  const r = options.report; const c = options.commit; const h = options.handoff;',
      '}',
    ].join('\n');
    const docs = [
      {
        skillName: 'demo',
        file: 'SKILL.md',
        text: [
          '```bash',
          'node <skill-dir>/scripts/tool.mjs run --input a.md',
          'node <skill-dir>/scripts/tool.mjs stamp --report r.md --handoff h.md',
          'node <skill-dir>/scripts/tool.mjs run <run>',
          'node <skill-dir>/scripts/tool.mjs run --input a.md --bogus b.md',
          'node <skill-dir>/scripts/tool.mjs run --commit abc1234',
          'node <skill-dir>/scripts/tool.mjs nope --input a.md',
          'node <skill-dir>/scripts/missing.mjs run',
          '```',
          'Refer to `node <skill-dir>/scripts/tool.mjs` as above.',
        ].join('\n'),
      },
    ];
    const resolve = (skill, file) => (skill === 'demo' && file === 'tool.mjs' ? '/virtual/tool.mjs' : null);
    const problems = findScriptFlagMismatches(docs, resolve, () => fakeScript);
    assert.equal(problems.length, 6, problems.join('\n'));
    assert.match(problems[0], /tool\.mjs run is missing required flag\(s\): --input/);
    assert.match(problems[1], /does not accept flag "--bogus"/);
    assert.match(problems[2], /tool\.mjs run does not accept flag "--commit"/);
    assert.match(problems[3], /tool\.mjs run is missing required flag\(s\): --input/);
    assert.match(problems[4], /does not accept subcommand "nope"/);
    assert.match(problems[5], /missing\.mjs does not exist/);
  });

  test('parseRetiredSkills and findRetiredSkillMentions catch a skill that still names a retired one', () => {
    const migrations = [
      '## Merged and retired skills',
      '',
      '| Old `<path>` | Now |',
      '|---|---|',
      '| `sdlc/atomic/old-a` | merged into `sdlc/atomic/new-a` |',
      '| `sdlc/atomic/old-b` | folded into `flow-x` and `flow-y` |',
    ].join('\n');
    const retired = parseRetiredSkills(migrations);
    assert.deepEqual(retired, [
      { from: 'sdlc/atomic/old-a', name: 'old-a', replacements: ['new-a'] },
      { from: 'sdlc/atomic/old-b', name: 'old-b', replacements: ['flow-x', 'flow-y'] },
    ]);
    const docs = [
      { skillName: 'flow-x', file: 'SKILL.md', text: 'Run `new-a`, then `old-b-extended`.' },
      { skillName: 'flow-y', file: 'SKILL.md', text: 'Run `old-a`.' },
    ];
    assert.deepEqual(findRetiredSkillMentions(docs, ['old-a', 'old-b']), ['flow-y/SKILL.md: old-a']);
  });

  test('findBrokenFlatLinks resolves valid flat cross-skill links and catches broken ones', () => {
    const existing = new Set(['skill-a/SKILL.md', 'skill-a/sub.md', 'skill-b/ears.md']);
    const docs = [
      {
        skillName: 'skill-a',
        file: 'SKILL.md',
        text: 'See [sub](sub.md), [ears](../skill-b/ears.md#rules), [gone](../skill-b/nope.md).',
      },
    ];
    const broken = findBrokenFlatLinks(docs, (s, f) => existing.has(`${s}/${f}`));
    assert.deepEqual(broken, ['skill-a/SKILL.md -> ../skill-b/nope.md (resolves to skill-b/nope.md)']);
  });
});

// ---------------------------------------------------------------------------
// Live repository dynamic wiring checks
// ---------------------------------------------------------------------------

describe('setup-katana-skills table, moved paths and transitive picks', () => {
  const skillsMd = readFileSync(join(SETUP_DIR, 'skills.md'), 'utf8');
  const migrationsMd = readFileSync(join(SETUP_DIR, 'migrations.md'), 'utf8');

  test('every published skill except setup-katana-skills has a row at its actual path', () => {
    for (const { name, relPath } of SKILLS) {
      if (name === 'setup-katana-skills') continue;
      assert.ok(
        skillsMd.includes(`| \`${name}\` | \`${relPath}\` |`),
        `setup-katana-skills/skills.md lacks a row for ${name} at ${relPath}`,
      );
    }
  });

  test('every row in setup-katana-skills/skills.md points to an existing published skill at its actual path', () => {
    assert.deepEqual(findOrphanedSkillTableRows(skillsMd, SKILLS_BY_NAME), []);
  });

  test('every moved-paths migration maps a gone old path to an existing skill', () => {
    const rows = [...migrationsMd.matchAll(/^\| `([^`]+)` \| `([^`]+)` \|$/gm)].map(([, from, to]) => ({ from, to }));
    assert.ok(rows.length > 0, 'migrations.md has no moved-paths rows');
    for (const { from, to } of rows) {
      assert.ok(existsSync(join(SKILLS_ROOT, to, 'SKILL.md')), `moved target ${to} does not exist`);
      assert.ok(!existsSync(join(SKILLS_ROOT, from)), `old path ${from} still exists`);
    }
  });

  test('every merged or retired skill path is gone, and what replaces it exists', () => {
    const retired = parseRetiredSkills(migrationsMd);
    assert.ok(retired.length > 0, 'migrations.md has no merged or retired skill rows');
    for (const { from, replacements } of retired) {
      assert.ok(!existsSync(join(SKILLS_ROOT, from)), `retired path ${from} still exists`);
      assert.ok(replacements.length > 0, `retired path ${from} names nothing that replaces it`);
      for (const replacement of replacements) {
        assert.ok(SKILLS_BY_NAME.has(replacement), `${from} is replaced by ${replacement}, which is no skill`);
      }
    }
  });

  test('no published skill names a merged or retired skill, except the migrations that map it', () => {
    const names = parseRetiredSkills(migrationsMd).map(({ name }) => name);
    const docs = ALL_DOCS.filter(({ skillName, file }) => !(skillName === 'setup-katana-skills' && file === 'migrations.md'));
    assert.deepEqual(findRetiredSkillMentions(docs, names), []);
  });

  test('technical design installs alone and comes with the first-run flows', () => {
    const graph = parsePickGraph(skillsMd, new Set(SKILLS_BY_NAME.keys()));
    const standalone = transitivePicks(graph, 'tech-design');
    assert.deepEqual([...standalone].sort(), ['draft-design', 'issue-tracker', 'survey-area', 'tech-design', 'triage-tech-design']);
    const inFactory = transitivePicks(parsePickGraph(skillsMd, new Set(SKILLS_BY_NAME.keys()), { factory: true }), 'tech-design');
    assert.deepEqual([...inFactory].sort(), ['draft-design', 'issue-tracker', 'resolve-workspace', 'survey-area', 'tech-design', 'triage-tech-design']);
    for (const entry of ['build-up-spec', 'implement-issue', 'tech-design']) {
      const picks = transitivePicks(graph, entry);
      assert.ok(picks.has('triage-tech-design') && picks.has('draft-design'), entry);
    }
    assert.deepEqual([...transitivePicks(graph, 'triage-tech-design')], ['triage-tech-design']);
    assert.ok(!transitivePicks(graph, 'draft-design').has('triage-tech-design'));
    for (const entry of ['build-up-spec', 'slice-spec', 'intake']) {
      assert.ok(transitivePicks(graph, entry).has('tech-design'), entry);
    }
  });

  test('MEI-314 AC1: repair-pr installs alone with the assessment, build, verification, review and refresh skills, and visual-pr on GitHub', () => {
    const known = new Set(SKILLS_BY_NAME.keys());
    const graph = parsePickGraph(skillsMd, known);
    const alone = ['assess-pr', 'build-issue', 'check-change', 'issue-tracker', 'open-pr', 'repair-pr', 'review-change', 'verify-behavior'];
    assert.deepEqual([...transitivePicks(graph, 'repair-pr')].sort(), alone);
    assert.deepEqual([...transitivePicks(parsePickGraph(skillsMd, known, { github: true }), 'repair-pr')].sort(), [...alone, 'visual-pr'].sort());
    assert.deepEqual([...transitivePicks(graph, 'assess-pr')], ['assess-pr'], 'the atomic assessment installs on its own');
  });

  test('picking implement-issue brings repair-pr and everything it needs, for the target hosts', () => {
    const known = new Set(SKILLS_BY_NAME.keys());
    const implement = readFileSync(join(SKILLS_BY_NAME.get('implement-issue').dir, 'SKILL.md'), 'utf8');
    assert.ok(parseRequiredSkills(implement, known, 'implement-issue').includes('repair-pr'), 'implement-issue requires repair-pr');
    for (const options of [{}, { github: true }, { factory: true }, { factory: true, github: true }]) {
      const graph = parsePickGraph(skillsMd, known, options);
      const picks = transitivePicks(graph, 'implement-issue');
      for (const needed of transitivePicks(graph, 'repair-pr')) assert.ok(picks.has(needed), `${JSON.stringify(options)}: ${needed}`);
      assert.equal(picks.has('visual-pr'), Boolean(options.github), `${JSON.stringify(options)}: visual-pr only for a GitHub target`);
    }
    const row = skillsMd.split('\n').find((line) => line.startsWith('| `implement-issue` |')) ?? '';
    assert.match(row, /`repair-pr`/, 'the skill table names repair-pr among what implement-issue needs');
  });

  test('every skill requirement is transitively covered by setup-katana-skills picks', () => {
    const known = new Set(SKILLS_BY_NAME.keys());
    const pickGraph = parsePickGraph(skillsMd, known);
    const requirements = new Map();

    for (const { name, dir } of SKILLS) {
      const skillMd = readFileSync(join(dir, 'SKILL.md'), 'utf8');
      const reqs = parseRequiredSkills(skillMd, known, name);
      if (reqs.length > 0) requirements.set(name, reqs);
    }

    assert.deepEqual(findMissingTransitivePicks(requirements, pickGraph), []);
  });

  test('in a factory repo, every skill requirement, the factory-only ones included, is covered by its picks', () => {
    const known = new Set(SKILLS_BY_NAME.keys());
    const pickGraph = parsePickGraph(skillsMd, known, { factory: true });
    const requirements = new Map();

    for (const { name, dir } of SKILLS) {
      const skillMd = readFileSync(join(dir, 'SKILL.md'), 'utf8');
      const reqs = [...parseRequiredSkills(skillMd, known, name), ...parseFactoryRequiredSkills(skillMd, known, name)];
      if (reqs.length > 0) requirements.set(name, reqs);
    }

    assert.deepEqual(findMissingTransitivePicks(requirements, pickGraph), []);
  });

  test('on GitHub, every skill requirement, the GitHub-only ones included, is covered by its picks', () => {
    const known = new Set(SKILLS_BY_NAME.keys());
    const pickGraph = parsePickGraph(skillsMd, known, { github: true });
    const requirements = new Map();

    for (const { name, dir } of SKILLS) {
      const skillMd = readFileSync(join(dir, 'SKILL.md'), 'utf8');
      const reqs = [...parseRequiredSkills(skillMd, known, name), ...parseGithubRequiredSkills(skillMd, known, name)];
      if (reqs.length > 0) requirements.set(name, reqs);
    }

    assert.deepEqual(findMissingTransitivePicks(requirements, pickGraph), []);
  });

  test('implement-issue and open-pr require visual-pr on GitHub, and setup brings it only there', () => {
    const known = new Set(SKILLS_BY_NAME.keys());
    for (const name of ['implement-issue', 'open-pr']) {
      const skillMd = readFileSync(join(SKILLS_BY_NAME.get(name).dir, 'SKILL.md'), 'utf8');
      assert.ok(parseGithubRequiredSkills(skillMd, known, name).includes('visual-pr'), `${name} requires visual-pr on GitHub`);
      assert.ok(!parseRequiredSkills(skillMd, known, name).includes('visual-pr'), `${name} needs no visual-pr off GitHub`);
      assert.ok(transitivePicks(parsePickGraph(skillsMd, known, { github: true }), name).has('visual-pr'), `${name} brings visual-pr on GitHub`);
      assert.ok(!transitivePicks(parsePickGraph(skillsMd, known), name).has('visual-pr'), `${name} brings no visual-pr off GitHub`);
    }
    // A factory repo publishes to its linked repos, so a linked repo on GitHub counts as GitHub.
    assert.match(sectionOf(skillsMd, 'What a pick brings with it').replace(/\s+/g, ' '), /On GitHub: `origin` or a factory repo's linked repo `remote` is there\./);
  });

  test('a single-repo setup leaves out the resolver, and a factory repo offers it', () => {
    const row = skillsMd.split('\n').find((line) => line.startsWith('| `resolve-workspace` |')) ?? '';
    assert.match(row.split('|').at(-2) ?? '', /<!-- factory-repo:start -->/);
  });
});

describe('upstream union pins', () => {
  const rootApm = readFileSync(join(REPO_ROOT, 'apm.yml'), 'utf8');
  const upstreamPinsMd = readFileSync(join(SETUP_DIR, 'upstream-pins.md'), 'utf8');
  const skillManifests = SKILLS.filter(({ dir }) => existsSync(join(dir, 'apm.yml'))).map(({ name, dir }) => ({
    name,
    text: readFileSync(join(dir, 'apm.yml'), 'utf8'),
  }));

  test('root apm.yml holds the union of every upstream skills selection declared by published skills', () => {
    assert.deepEqual(findMissingUpstreamUnionPaths(rootApm, skillManifests), []);
  });

  test('setup-katana-skills/upstream-pins.md lists the exact set of skills with apm.yml dependencies', () => {
    const withDeps = new Set(skillManifests.filter(({ text }) => /^dependencies:/m.test(text)).map(({ name }) => name));
    const explore = sectionOf(upstreamPinsMd, 'Step 1: explore') ?? '';
    const listedInExplore = new Set(
      [...explore.matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]).filter((n) => SKILLS_BY_NAME.has(n)),
    );
    assert.deepEqual([...listedInExplore].sort(), [...withDeps].sort());
  });
});

describe('verification pack location reaches the skills that take it', () => {
  const known = new Set(SKILLS_BY_NAME.keys());
  const withText = SKILLS.map((skill) => ({ ...skill, text: readFileSync(join(skill.dir, 'SKILL.md'), 'utf8') }));
  const packTaking = packTakingSkills(withText);

  test('the pre-build skills and the reviewer take a verification-map input', () => {
    for (const name of ['build-issue', 'review-change', 'survey-area', 'reproduce-bug', 'verify-change']) {
      assert.ok(packTaking.has(name), `${name} must declare a verification-map input`);
    }
  });

  test('every flow binds Verification: and passes verification-map on each explicit call', () => {
    const flows = withText
      .filter(({ relPath }) => relPath.startsWith('sdlc/flows/'))
      .map(({ name, dir, text }) => ({
        name,
        required: parseRequiredSkills(text, known, name),
        docs: skillMarkdownFiles(dir),
      }));
    for (const flow of ['intake', 'build-up-spec', 'bug-intake', 'slice-spec', 'implement-issue']) {
      const entry = flows.find(({ name }) => name === flow);
      assert.ok(entry?.required.some((skill) => packTaking.has(skill)), `${flow} must require a pack-taking skill`);
    }
    assert.deepEqual(findMissingVerificationMapWiring(flows, packTaking), []);
  });
});

describe('workspace bindings reach the skills that take them', () => {
  const known = new Set(SKILLS_BY_NAME.keys());
  const withText = SKILLS.map((skill) => ({ ...skill, text: readFileSync(join(skill.dir, 'SKILL.md'), 'utf8') }));
  const workspaceTaking = inputTakingSkills(withText, 'workspace');
  const flows = withText
    .filter(({ relPath }) => relPath.startsWith('sdlc/flows/'))
    .map(({ name, dir, text }) => ({
      name,
      required: parseRequiredSkills(text, known, name),
      factoryRequired: parseFactoryRequiredSkills(text, known, name),
      docs: skillMarkdownFiles(dir),
    }));

  test('the code-reading skills take a workspace input', () => {
    for (const name of ['survey-area', 'reproduce-bug', 'draft-design']) {
      assert.ok(workspaceTaking.has(name), `${name} must declare a workspace input`);
    }
  });

  test('every planning flow and the implementation flow resolve the workspace, pass it on each call and route its decision', () => {
    for (const flow of ['intake', 'build-up-spec', 'bug-intake', 'tech-design', 'slice-spec', 'implement-issue']) {
      const entry = flows.find(({ name }) => name === flow);
      assert.ok(entry?.required.some((skill) => workspaceTaking.has(skill)), `${flow} must require a workspace-taking skill`);
    }
    assert.deepEqual(findMissingWorkspaceWiring(flows, workspaceTaking), []);
  });
});

describe('documented script CLI flags match actual script parsers', () => {
  test('every script invocation across all published skills uses an existing script, valid subcommand and valid flags', () => {
    const resolveScript = (ownerSkill, scriptFile) => {
      const skill = SKILLS_BY_NAME.get(ownerSkill);
      if (!skill) return null;
      const candidate = join(skill.dir, 'scripts', scriptFile);
      return existsSync(candidate) ? candidate : null;
    };
    assert.deepEqual(findScriptFlagMismatches(ALL_DOCS, resolveScript), []);
  });
});

describe('relative links and sibling disclosure under flat deployment', () => {
  test('every relative link across all published skills resolves under flat deployment', () => {
    const fileExistsInSkill = (skillName, relFile) => {
      const skill = SKILLS_BY_NAME.get(skillName);
      return Boolean(skill && existsSync(join(skill.dir, relFile)));
    };
    assert.deepEqual(findBrokenFlatLinks(ALL_DOCS, fileExistsInSkill), []);
  });

  test('every top-level Markdown sibling file beside SKILL.md is linked from SKILL.md', () => {
    const unlinked = [];
    for (const { relPath, dir } of SKILLS) {
      const skillMd = readFileSync(join(dir, 'SKILL.md'), 'utf8');
      const siblings = readdirSync(dir).filter((file) => file.endsWith('.md') && file !== 'SKILL.md');
      for (const file of siblings) {
        const pattern = new RegExp(`\\]\\((?:\\./)?${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:#[^)]*)?\\)`);
        if (!pattern.test(skillMd)) unlinked.push(`${relPath}/${file}`);
      }
    }
    assert.deepEqual(unlinked, []);
  });
});

// ---------------------------------------------------------------------------
// 6. Verification pack entry points and the Verification: line in setup-katana-skills
// ---------------------------------------------------------------------------

/** Labels of the `### Implementation` lines a script reads with `parseField(section, '<Label>')`. */
export function implementationLabelsRead(scriptSource) {
  return [...new Set([...scriptSource.matchAll(/\bparseField\(\s*section\s*,\s*'([^']+)'\s*\)/g)].map((m) => m[1]))].sort();
}

/** The template lines under `### Implementation` in `agents-block.md`'s fenced block. */
export function templateImplementationLines(agentsBlockMd) {
  const fenced = agentsBlockMd.match(/````markdown\n([\s\S]*?)\n````/)?.[1] ?? '';
  const lines = fenced.split('\n');
  const start = lines.findIndex((line) => /^### Implementation\s*$/.test(line));
  if (start === -1) return [];
  const end = lines.findIndex((line, i) => i > start && /^#{2,3} /.test(line));
  return lines.slice(start + 1, end === -1 ? undefined : end).filter((line) => line.trim() !== '');
}

/** Labels from `templateLines` that are missing a `[if ...] <Label>: {{...}}` slot. */
export function findMissingTemplateSlots(labels, templateLines) {
  return labels.filter((label) => !templateLines.some((line) => new RegExp(`^(?:\\[if [^\\]]+\\] )?${label}: \\{\\{`).test(line)));
}

describe('verification pack setup wiring', () => {
  const known = new Set(SKILLS_BY_NAME.keys());
  const skillsMd = readFileSync(join(SETUP_DIR, 'skills.md'), 'utf8');
  const setupMd = readFileSync(join(SETUP_DIR, 'SKILL.md'), 'utf8');
  const graph = parsePickGraph(skillsMd, known);

  test('unit: findMissingTemplateSlots flags a label the block template would drop on reinstall', () => {
    const template = ['[if checks] Checks: {{checks}}.', 'Mutation: {{mutation}}.', 'Verification: docs/verification'];
    assert.deepEqual(findMissingTemplateSlots(['Checks', 'Mutation', 'Verification'], template), ['Verification']);
    assert.deepEqual(implementationLabelsRead("parseField(section, 'Checks'); parseField( section, 'Formal model' )"), [
      'Checks',
      'Formal model',
    ]);
  });

  test('AC9: create-verification-map is an optional pick that brings verify-behavior and is brought by no other pick', () => {
    assert.ok(transitivePicks(graph, 'create-verification-map').has('verify-behavior'));
    const forcing = [...known].filter(
      (name) => name !== 'create-verification-map' && transitivePicks(graph, name).has('create-verification-map'),
    );
    assert.deepEqual(forcing, []);
  });

  test('AC9: setup names every user-invoked skill it manages by its command in the report, without running it', () => {
    const report = sectionOf(setupMd, '7. Report') ?? '';
    const missing = SKILLS.filter(({ name, dir }) => {
      if (name.startsWith('setup-')) return false; // a setup skill is what the user just ran, or runs from elsewhere
      return /^disable-model-invocation:\s*true\s*$/m.test(frontmatterOf(readFileSync(join(dir, 'SKILL.md'), 'utf8')));
    }).filter(({ name }) => !report.includes(`/${name}`));
    assert.deepEqual(missing.map(({ name }) => name), []);
  });

  test('AC10: a reinstall keeps every Implementation line the skills read, the Verification: line included', () => {
    const repoFacts = readFileSync(join(SKILLS_ROOT, 'sdlc/flows/implement-issue/scripts/repo-facts.mjs'), 'utf8');
    const labels = implementationLabelsRead(repoFacts);
    assert.ok(labels.includes('Verification'), 'repo-facts.mjs reads the Verification: line');
    const template = templateImplementationLines(readFileSync(join(SETUP_DIR, 'agents-block.md'), 'utf8'));
    assert.deepEqual(findMissingTemplateSlots(labels, template), []);
  });
});
