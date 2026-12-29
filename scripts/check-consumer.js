#!/usr/bin/env node
// Installs every published skill into a new project, as a consumer does, and runs the shipped scripts there
// in every shell this system has. CI runs it on Linux and on native Windows; it needs apm, pwsh and the
// network, so npm test leaves it out. HEAD must be on a branch of the repository it installs from.
// Usage: node scripts/check-consumer.js [<repository URL, a fork's for example>]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { runSpecs } from "./offline-suite.js";
import { findSkills } from "./sync-readme.js";

const repo = process.argv[2] ?? "https://github.com/Meito-ai/katana-sdlc-skills";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
process.chdir(root);

function run(command, args, cwd = root) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (error) throw error;
  assert.equal(status, 0, `${[command, ...args].join(" ")} exited ${status}\n${stdout}\n${stderr}`);
  return stdout;
}

/** Every file under `folder`, by its relative path. */
const filesIn = (folder) =>
  new Map(
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .sort()
      .map((path) => [relative(folder, path).replaceAll("\\", "/"), readFileSync(path, "utf8")]),
  );

const differences = (before, after) => [...new Set([...before.keys(), ...after.keys()])].filter((path) => before.get(path) !== after.get(path));

const skills = findSkills();
// The skills' upstream dependency, as this repository's own manifest declares it.
const upstream = readFileSync("apm.yml", "utf8").match(/^ {4}- git: mattpocock\/skills\n(?: {6}.*\n?)+/m)[0];
const ref = run("git", ["rev-parse", "HEAD"]).trim();

console.log("Specs of the shipped scripts:");
const names = skills.map((path) => basename(path));
runSpecs(...readdirSync("test").filter((folder) => names.includes(folder)).map((folder) => `test/${folder}/**/*.spec.js`));

const temp = mkdtempSync(join(tmpdir(), "katana-consumer-"));
try {
  const project = join(temp, "Żółw shop");
  mkdirSync(project);
  installConsumer(project);
  runInstalledCommands(project);
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
}

function installConsumer(project) {
  run("git", ["init", "-q"], project);
  writeFileSync(join(project, "package.json"), '{ "name": "shop" }\n');
  writeFileSync(
    join(project, "apm.yml"),
    [
      "name: shop", "version: 1.0.0", "targets: [agent-skills, claude]", "dependencies:", "  apm:",
      ...skills.flatMap((path) => [`    - git: ${repo}`, `      path: ${path}`, `      ref: ${ref}`]),
      upstream,
    ].join("\n"),
  );

  run("apm", ["install"], project);
  for (const folder of [".claude/skills", ".agents/skills"]) {
    for (const path of skills) {
      const deployed = filesIn(join(project, folder, basename(path)));
      deployed.delete("LICENSE"); // apm adds the repository's own
      assert.deepEqual(differences(filesIn(path), deployed), [], `${path} in ${folder}`);
    }
    for (const [, name] of upstream.matchAll(/^ {8}- .*\/(.+)$/gm)) assert.ok(existsSync(join(project, folder, name, "SKILL.md")), `${name} is not in ${folder}`);
  }
  const installed = filesIn(project);
  run("apm", ["install", "--frozen"], project);
  run("apm", ["install"], project);
  assert.deepEqual(differences(installed, filesIn(project)), [], "a repeated install changed files");
  console.log(`Installed ${skills.length} skills at ${ref}; repeating the install changed nothing.`);
}

function runInstalledCommands(project) {
  const title = `Zażółć "gęślą" $HOME \`jaźń\` it's`;
  const crlf = (text) => text.replaceAll("\n", "\r\n");
  writeFileSync(join(temp, "my items.json"), `\uFEFF${crlf(JSON.stringify([{ id: "A-1", title, bv: 1, rroe: 1, tc: 1, size: 1 }], null, 2))}`);
  writeFileSync(join(temp, "my card.md"), crlf(`## Goal\n${title}\n`));
  writeFileSync(
    join(temp, "my content.md"),
    crlf(`## Summary\n\n${title}\n\n_No visual: demo._\n\n## Evidence\n\n- **Before:** a\n  **After:** b\n\n## Merge Danger\n\n**Door:** two-way\n\n**Blast Radius:** none\n`),
  );

  // Each command as a skill writes it, in the project's root.
  const script = (skill, name) => `node '.agents/skills/${skill}/scripts/${name}'`;
  const file = (name) => `'${join(temp, name)}'`;
  const commands = {
    [`${script("wsjf", "wsjf.mjs")} rank --input ${file("my items.json")} --today 2026-01-02 --format json`]: ({ stdout }) =>
      assert.equal(JSON.parse(stdout).ranked[0].title, title),
    [`${script("wsjf", "wsjf.mjs")} upsert --description ${file("my card.md")} --bv 1 --rroe 1 --tc 1 --size 1 --scored 2026-01-02 > ${file("scored card.md")}`]: () => {
      const card = readFileSync(join(temp, "scored card.md"), "utf8");
      assert.ok(card.startsWith(crlf(`## Goal\n${title}\n\n## WSJF\n`)), card);
    },
    [`${script("visual-pr", "cli.mjs")} write --input ${file("my content.md")} --output ${file("my description.md")}`]: () => {
      assert.ok(readFileSync(join(temp, "my description.md"), "utf8").includes(`## Summary\n\n${title}\n`));
      rmSync(join(temp, "my description.md"));
    },
    [script("paas-pulumi-infra-setup", "detect.mjs")]: ({ stdout }) => assert.equal(JSON.parse(stdout).repoName, "shop"),
    [`${script("resolve-workspace", "inventory.mjs")} .`]: ({ stdout }) => assert.ok(JSON.parse(stdout)),
    [`${script("open-pr", "guard.mjs")} --pr 'https://github.com/acme/shop/pull/3'`]: ({ status }) => assert.equal(status, 2),
    [`${script("check-merge", "merged.mjs")} --pr 'https://github.com/acme/shop/pull/3'`]: ({ status }) => assert.equal(status, 2),
  };
  const shells = { "PowerShell": ["pwsh", "-NoProfile", "-Command"], ...(process.platform === "win32" ? {} : { sh: ["sh", "-c"] }) };
  // visual-pr stamps the current commit.
  run("git", ["add", "-A"], project);
  run("git", ["-c", "user.name=demo", "-c", "user.email=demo@example.com", "commit", "-qm", "demo"], project);
  for (const [name, [shell, ...args]] of Object.entries(shells)) {
    for (const [command, check] of Object.entries(commands)) {
      const result = spawnSync(shell, [...args, name === "PowerShell" ? `${command}; exit $LASTEXITCODE` : command], { cwd: project, encoding: "utf8" });
      try {
        check(result);
      } catch (error) {
        throw new Error(`${name}: ${command}\n${result.stdout}\n${result.stderr}`, { cause: error });
      }
    }
    console.log(`Ran ${Object.keys(commands).length} installed commands in ${name}.`);
  }
}
