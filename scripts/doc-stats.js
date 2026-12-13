#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { SCENARIOS } from "../eval/scenarios.js";
import { findSkills } from "./sync-readme.js";

// The same suite as npm test. TAP keeps the summary stable across Node versions and terminals.
function offlineCount() {
  const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "test/**/*.spec.js"], {
    encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
  });
  if (run.error) throw run.error;
  const passed = Number(run.stdout.match(/^# pass (\d+)$/m)?.[1]);
  const tests = Number(run.stdout.match(/^# tests (\d+)$/m)?.[1]);
  if (run.status !== 0 || !passed || tests !== passed) {
    console.error(run.stdout, run.stderr);
    throw new Error("The full offline suite must pass before publishing counts.");
  }
  console.log(`All ${passed} offline tests passed.`);
  return passed;
}

const readme = readFileSync("README.md", "utf8");
const block = /^<!-- stats:start -->$[\s\S]*?^<!-- stats:end -->$/gm;
if (readme.match(block)?.length !== 1) throw new Error("README.md needs one stats:start / stats:end block.");
const skills = findSkills();
const atomic = skills.filter((path) => path.startsWith("src/skills/sdlc/atomic/"));
const mandatory = SCENARIOS.filter((scenario) => (scenario.suite ?? "mandatory") === "mandatory");
const atomicScenarios = mandatory.filter((scenario) => (scenario.kind ?? "atomic") === "atomic");
const journeyScenarios = mandatory.filter((scenario) => scenario.kind === "journey");
const diagnosticScenarios = SCENARIOS.filter((scenario) => scenario.suite === "diagnostic");
const evaluated = new Set(atomicScenarios.map((scenario) => scenario.skill));
const stats = [
  "<!-- stats:start -->",
  "",
  `**${skills.length}** published skills, including **${atomic.length}** atomic skills.`,
  `**${offlineCount()}** offline tests passed in the full suite.`,
  "",
  `**Evaluation inventory** · **${mandatory.length}** mandatory scenarios (**${atomicScenarios.length}** across **${evaluated.size}** atomic skills + **${journeyScenarios.length}** workflow journeys; **${diagnosticScenarios.length}** separate diagnostic). Listing or planning scenarios runs no model.`,
  "",
  "<!-- stats:end -->",
].join("\n");
const next = readme.replace(block, stats);
if (next !== readme) {
  if (process.argv.includes("--write")) writeFileSync("README.md", next);
  else {
    console.error("README.md statistics are stale. Run npm run docs:refresh. Expected:\n" + stats);
    process.exitCode = 1;
  }
}
