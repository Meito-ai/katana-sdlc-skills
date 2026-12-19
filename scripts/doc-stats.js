#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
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

/**
 * Splits the scenarios into the published inventory: mandatory atomic-skill coverage, workflow
 * journeys and diagnostics. A workflow journey runs a flow or hands off between skills; a multi-step
 * scenario naming one atomic skill alone covers that skill, though the runner needs `kind: journey`
 * to run its steps. A single-step scenario of a flow skill (in `flowSkills`) is a workflow scenario.
 */
export function inventory(scenarios, atomicSkills, flowSkills = new Set()) {
  const mandatory = scenarios.filter((scenario) => (scenario.suite ?? "mandatory") === "mandatory");
  const named = (scenario) => [...new Set([scenario.skill, ...(scenario.skills ?? [])].filter(Boolean))];
  const coversOneAtomic = (scenario) => named(scenario).length === 1 && atomicSkills.has(named(scenario)[0]);
  const runsFlow = (scenario) => named(scenario).some((skill) => flowSkills.has(skill));
  const journeys = mandatory.filter((scenario) => (scenario.kind === "journey" && !coversOneAtomic(scenario)) || runsFlow(scenario));
  const atomic = mandatory.filter((scenario) => !journeys.includes(scenario));
  return {
    mandatory,
    atomic,
    journeys,
    diagnostics: scenarios.filter((scenario) => scenario.suite === "diagnostic"),
    evaluated: new Set(atomic.map((scenario) => scenario.skill)),
  };
}

function main() {
  const readme = readFileSync("README.md", "utf8");
  const block = /^<!-- stats:start -->$[\s\S]*?^<!-- stats:end -->$/gm;
  if (readme.match(block)?.length !== 1) throw new Error("README.md needs one stats:start / stats:end block.");
  const skills = findSkills();
  const atomic = skills.filter((path) => path.startsWith("src/skills/sdlc/atomic/"));
  const { mandatory, atomic: atomicScenarios, journeys: journeyScenarios, diagnostics: diagnosticScenarios, evaluated } =
    inventory(SCENARIOS, new Set(atomic.map((path) => basename(path))), new Set(skills.filter((path) => path.startsWith("src/skills/sdlc/flows/")).map((path) => basename(path))));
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
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
