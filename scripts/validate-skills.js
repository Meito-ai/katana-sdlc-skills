#!/usr/bin/env node
/**
 * Validates the skills this repo publishes, and catches the one pairing that
 * is easy to forget.
 *
 * Skills live at src/skills/<name>/SKILL.md (nesting under a category
 * directory is allowed). Consumers install each one by its subpath at a tag,
 * which is why the source can live here rather than in apm's .apm/skills/.
 *
 * Checks, all measured against apm 0.32.0 (1 and 5 again against 0.39.4):
 *
 *  1. Frontmatter `name:` must equal the skill's directory name, and the
 *     frontmatter must be ASCII-only. apm enforces both; a mismatch changes
 *     the deployed name or fails the install.
 *  2. `description:` must exist and be <= 1024 chars.
 *  3. Every skill must have a matching `- ./src/skills/<path>` entry under
 *     devDependencies in the root apm.yml. Without it the skill still
 *     publishes to consumers, but `apm install` does not deploy it into this
 *     repo's .claude/skills/ -- so you cannot use or test your own skill while
 *     writing it, and nothing tells you why.
 *  4. An SDLC skill (anything under src/skills/sdlc/) sits in the folder named
 *     for its kind: sdlc/flows/<name>, sdlc/atomic/<name>,
 *     sdlc/adapters/<name>, or sdlc/utilities/<name>.
 *  5. A skill's own apm.yml must not declare a dependency on this repo. The
 *     transitive git copy replaces the local self-reference on `apm install`
 *     ("last installed wins", in either entry order), so the published
 *     version of the sibling would overwrite the one being edited.
 *  6. The word budget and sibling disclosure: a `description:` over 35 words,
 *     a SKILL.md body over 1,500 words, an active-path total (SKILL.md body +
 *     top-level sibling .md files + largest .md file per subdirectory) over
 *     4,500 words for SDLC skills (7,000 for non-SDLC skills; ACTIVE_PATH_OVERRIDES
 *     names the exceptions), or a sibling
 *     .md file / .md-holding subdirectory not disclosed from SKILL.md is an
 *     error.
 */
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = "src/skills";
const APM_YML = "apm.yml";
const DESCRIPTION_WORDS = 35;
const BODY_WORDS = 1500;
const SDLC_ACTIVE_PATH_WORDS = 4500;
const OTHER_ACTIVE_PATH_WORDS = 7000;
// Approved per-skill exceptions, keyed by skill path. implement-issue carries the
// fix-cycle pause rules on top of an already trimmed active path.
const ACTIVE_PATH_OVERRIDES = { "src/skills/sdlc/flows/implement-issue": 4600 };
const errors = [];

const wordCount = (text) => text.split(/\s+/).filter(Boolean).length;
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every .md file inside dir recursively. */
function markdownFilesUnder(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...markdownFilesUnder(full));
    else if (entry.endsWith(".md")) out.push(full);
  }
  return out;
}

/** Checks body budget, active-path word budget, and sibling/subdirectory disclosure for one skill. */
function checkWordBudgetsAndDisclosure(dir, skillMd, refPath, isSdlc, bodyText) {
  const body = wordCount(bodyText);
  if (body > BODY_WORDS) {
    errors.push(`${skillMd} body is ${body} words (budget: ${BODY_WORDS}); move branch-only material to a sibling file`);
  }

  let activePathWords = body;
  for (const entry of readdirSync(dir).sort()) {
    if (entry.startsWith(".") || entry === "SKILL.md") continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      const nestedMds = markdownFilesUnder(full);
      if (nestedMds.length === 0) continue;
      const largest = Math.max(...nestedMds.map((file) => wordCount(readFileSync(file, "utf8"))));
      activePathWords += largest;
      const dirRef = new RegExp(`(?:\\]\\((?:\\./)?${escapeRegex(entry)}(?:/[^)]*)?\\)|\\b${escapeRegex(entry)}/)`);
      if (!dirRef.test(bodyText)) {
        errors.push(`${refPath}/${entry}/ is not referenced from SKILL.md`);
      }
    } else if (entry.endsWith(".md")) {
      activePathWords += wordCount(readFileSync(full, "utf8"));
      const fileLink = new RegExp(`\\]\\((?:\\./)?${escapeRegex(entry)}(?:#[^)]*)?\\)`);
      if (!fileLink.test(bodyText)) {
        errors.push(`${refPath}/${entry} is not linked from SKILL.md`);
      }
    }
  }

  const activeBudget = ACTIVE_PATH_OVERRIDES[refPath] ?? (isSdlc ? SDLC_ACTIVE_PATH_WORDS : OTHER_ACTIVE_PATH_WORDS);
  if (activePathWords > activeBudget) {
    errors.push(
      `${refPath} active-path total is ${activePathWords} words (budget: ${activeBudget}); trim prompt bloat instead of overflowing into sibling files`
    );
  }
}

if (!existsSync(ROOT)) {
  console.error(`x ${ROOT} does not exist.`);
  process.exit(1);
}

/** Every directory at any depth that contains a SKILL.md. */
function findSkills(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (!statSync(full).isDirectory()) continue;
    if (existsSync(join(full, "SKILL.md"))) out.push(full);
    else out.push(...findSkills(full));
  }
  return out;
}

const skillDirs = findSkills(ROOT);

// Self-reference entries in apm.yml, e.g. "- ./src/skills/sdlc/utilities/branch-shutdown".
const apmYml = readFileSync(APM_YML, "utf8");
const selfRefs = new Set(
  [...apmYml.matchAll(/^\s*-\s+\.\/(src\/skills\/[^\s#]+?)\/?\s*$/gm)].map((m) => m[1])
);

// This repo as "owner/name", from the root apm.yml's `repository:` URL.
const thisRepo = apmYml
  .match(/^repository:[ \t]*["']?https?:\/\/[^/\s]+\/([^/\s"']+\/[^/\s"'#]+?)(?:\.git)?["']?[ \t]*$/m)?.[1];
if (!thisRepo) errors.push(`${APM_YML} has no "repository:" URL to check sibling dependencies against`);

for (const dir of skillDirs) {
  const name = dir.split(sep).pop();
  const skillMd = join(dir, "SKILL.md");
  const text = readFileSync(skillMd, "utf8");
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);

  if (!fm) {
    errors.push(`${skillMd} has no YAML frontmatter block`);
    continue;
  }
  if (/[^\x00-\x7F]/.test(fm[1])) {
    errors.push(`${skillMd} frontmatter has non-ASCII characters (apm requires ASCII)`);
  }

  const declared = fm[1].match(/^name:[ \t]*["']?([^"'\n]+?)["']?[ \t]*$/m)?.[1];
  if (!declared) errors.push(`${skillMd} frontmatter has no "name:" field`);
  else if (declared !== name) {
    errors.push(`${skillMd} frontmatter name "${declared}" != directory name "${name}"`);
  }

  const description = fm[1].match(/^description:[ \t]*["']?([^\n]+?)["']?[ \t]*$/m)?.[1];
  if (!description) errors.push(`${skillMd} frontmatter has no "description:" field`);
  else if (description.length > 1024) {
    errors.push(`${skillMd} description is ${description.length} chars (apm limit: 1024)`);
  }
  const descriptionWords = description ? wordCount(description) : 0;
  if (descriptionWords > DESCRIPTION_WORDS) {
    errors.push(`${skillMd} description is ${descriptionWords} words (budget: ${DESCRIPTION_WORDS})`);
  }

  const refPath = relative(".", dir).split(sep).join("/");
  const rel = refPath.slice(ROOT.length + 1);
  const isSdlc = /^sdlc(\/|$)/.test(rel);
  checkWordBudgetsAndDisclosure(dir, skillMd, refPath, isSdlc, text.slice(fm[0].length));

  const skillApm = join(dir, APM_YML);
  if (thisRepo && existsSync(skillApm)) {
    // `- git: owner/name/...`, `- git: https://host/owner/name...` or the `- owner/name/...` shorthand.
    const repo = escapeRegex(thisRepo);
    const own = new RegExp(`^\\s*(?:-\\s*)?(?:git:\\s*)?["']?(?:https?://[^/\\s]+/)?${repo}(?:[/#"'\\s]|\\.git|$)`, "im");
    if (own.test(readFileSync(skillApm, "utf8"))) {
      errors.push(
        `${skillApm} declares a dependency on ${thisRepo} itself.\n` +
          `    On apm install the published copy replaces the local self-reference.\n` +
          `    State the sibling in SKILL.md and let setup-katana-skills install it.`
      );
    }
  }

  if (isSdlc && !/^sdlc\/(flows|atomic|adapters|utilities)\/[^/]+$/.test(rel)) {
    errors.push(
      `${dir} is an SDLC skill outside the flows, atomic, adapters and utilities folders.\n` +
        `    Move it to ${ROOT}/sdlc/{flows,atomic,adapters,utilities}/${name}.`
    );
  }

  if (!selfRefs.has(refPath)) {
    errors.push(
      `${dir} has no self-reference in ${APM_YML}.\n` +
        `    It will publish to consumers but will NOT be installed into\n` +
        `    .claude/skills/ here, so you cannot use it while authoring.\n` +
        `    Add under devDependencies.apm:  - ./${refPath}`
    );
  }
}

// A self-reference pointing at a skill that no longer exists fails the install.
for (const ref of selfRefs) {
  if (!existsSync(join(ref, "SKILL.md"))) {
    errors.push(`${APM_YML} references ./${ref} but ${ref}/SKILL.md does not exist`);
  }
}

if (errors.length > 0) {
  console.error(`x ${errors.length} problem(s):\n`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  skillDirs.length === 0
    ? `ok ${ROOT} is valid (no skills authored yet)`
    : `ok ${skillDirs.length} skill(s) valid: ${skillDirs
        .map((d) => relative(ROOT, d).split(sep).join("/"))
        .sort()
        .join(", ")}`
);
