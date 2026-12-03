#!/usr/bin/env node
/**
 * Validates the skills this repo publishes, and catches the one pairing that
 * is easy to forget.
 *
 * Skills live at src/skills/<name>/SKILL.md (nesting under a category
 * directory is allowed). Consumers install each one by its subpath at a tag,
 * which is why the source can live here rather than in apm's .apm/skills/.
 *
 * Checks, all measured against apm 0.32.0:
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
 *     for its kind: sdlc/flows/<name> or sdlc/atomic/<name>.
 *  5. A skill's own apm.yml must not declare a dependency on this repo. The
 *     transitive git copy replaces the local self-reference on `apm install`
 *     ("last installed wins", in either entry order), so the published
 *     version of the sibling would overwrite the one being edited.
 *  6. The word budget: a `description:` over 35 words is an error, a SKILL.md
 *     body over 1,500 words a warning. The description is in every agent's
 *     context all the time; the body is read on every run. Sibling files are
 *     read only when the body points to them, so they have no budget.
 */
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = "src/skills";
const APM_YML = "apm.yml";
const DESCRIPTION_WORDS = 35;
const BODY_WORDS = 1500;
const errors = [];
const warnings = [];

const wordCount = (text) => text.split(/\s+/).filter(Boolean).length;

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

// Self-reference entries in apm.yml, e.g. "- ./src/skills/sdlc/flows/branch-shutdown".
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

  const body = wordCount(text.slice(fm[0].length));
  if (body > BODY_WORDS) {
    warnings.push(`${skillMd} body is ${body} words (budget: ${BODY_WORDS}); move branch-only material to a sibling file`);
  }

  const skillApm = join(dir, APM_YML);
  if (thisRepo && existsSync(skillApm)) {
    // `- git: owner/name/...`, `- git: https://host/owner/name...` or the `- owner/name/...` shorthand.
    const repo = thisRepo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const own = new RegExp(`^\\s*(?:-\\s*)?(?:git:\\s*)?["']?(?:https?://[^/\\s]+/)?${repo}(?:[/#"'\\s]|\\.git|$)`, "im");
    if (own.test(readFileSync(skillApm, "utf8"))) {
      errors.push(
        `${skillApm} declares a dependency on ${thisRepo} itself.\n` +
          `    On apm install the published copy replaces the local self-reference.\n` +
          `    State the sibling in SKILL.md and let setup-katana-skills install it.`
      );
    }
  }

  const refPath = relative(".", dir).split(sep).join("/");
  const rel = refPath.slice(ROOT.length + 1);
  if (/^sdlc(\/|$)/.test(rel) && !/^sdlc\/(flows|atomic)\/[^/]+$/.test(rel)) {
    errors.push(
      `${dir} is an SDLC skill outside the atomic and flows folders.\n` +
        `    Move it to ${ROOT}/sdlc/flows/${name} (or sdlc/atomic/${name} once it meets the atomic contract).`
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

for (const w of warnings) console.error(`! ${w}`);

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
