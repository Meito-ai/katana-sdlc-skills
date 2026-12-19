#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { SCENARIOS } from "../eval/scenarios.js";
import { findSkills } from "./sync-readme.js";

// The same suite as npm test. TAP keeps the summary stable across Node versions and terminals.
function runOfflineSuite() {
  const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "test/**/*.spec.js"], {
    encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
  });
  if (run.error) throw run.error;
  const count = (label) => Number(run.stdout.match(new RegExp(`^# ${label} (\\d+)$`, "m"))?.[1] ?? NaN);
  const tests = count("tests");
  const passed = count("pass");
  const failed = count("fail");
  const skipped = count("skipped");
  const todo = count("todo");
  const cancelled = count("cancelled");
  const emptySpecFile = /^ok \d+ - .*\.spec\.js$/m.test(run.stdout);
  if (
    run.status !== 0 ||
    !(tests > 0) ||
    !(passed > 0) ||
    tests !== passed ||
    failed !== 0 ||
    skipped !== 0 ||
    todo !== 0 ||
    cancelled !== 0 ||
    emptySpecFile
  ) {
    console.error(run.stdout, run.stderr);
    throw new Error("The full offline suite must pass with non-empty specs and zero failed, skipped, todo or cancelled tests.");
  }
  console.log(`All ${passed} offline tests passed (${tests} total, 0 skipped, 0 failed).`);
  return passed;
}

/**
 * Splits the scenarios into the published inventory: mandatory atomic-skill coverage, adapter
 * coverage, workflow journeys and diagnostics. A workflow journey runs a flow or hands off between
 * skills; a multi-step scenario naming one atomic skill or adapter alone covers that skill, though
 * the runner needs `kind: journey` to run its steps. A single-step scenario of a flow skill (in
 * `flowSkills`) is a workflow scenario.
 */
export function inventory(scenarios, atomicSkills, flowSkills = new Set(), adapterSkills = new Set()) {
  const mandatory = scenarios.filter((scenario) => (scenario.suite ?? "mandatory") === "mandatory");
  const named = (scenario) => [...new Set([scenario.skill, ...(scenario.skills ?? [])].filter(Boolean))];
  const coversOneAtomic = (scenario) => named(scenario).length === 1 && atomicSkills.has(named(scenario)[0]);
  const coversOneAdapter = (scenario) => named(scenario).length === 1 && adapterSkills.has(named(scenario)[0]);
  const runsFlow = (scenario) => named(scenario).some((skill) => flowSkills.has(skill));
  const journeys = mandatory.filter(
    (scenario) => (scenario.kind === "journey" && !coversOneAtomic(scenario) && !coversOneAdapter(scenario)) || runsFlow(scenario),
  );
  const adapters = mandatory.filter((scenario) => !journeys.includes(scenario) && coversOneAdapter(scenario));
  const atomic = mandatory.filter((scenario) => !journeys.includes(scenario) && !adapters.includes(scenario));
  return {
    mandatory,
    atomic,
    adapters,
    journeys,
    diagnostics: scenarios.filter((scenario) => scenario.suite === "diagnostic"),
    evaluated: new Set(atomic.map((scenario) => scenario.skill)),
    evaluatedAdapters: new Set(adapters.map((scenario) => scenario.skill)),
  };
}

function main() {
  const readme = readFileSync("README.md", "utf8");
  const block = /^<!-- stats:start -->$[\s\S]*?^<!-- stats:end -->$/gm;
  if (readme.match(block)?.length !== 1) throw new Error("README.md needs one stats:start / stats:end block.");
  runOfflineSuite();
  const skills = findSkills();
  const atomic = skills.filter((path) => path.startsWith("src/skills/sdlc/atomic/"));
  const flows = skills.filter((path) => path.startsWith("src/skills/sdlc/flows/"));
  const adapters = skills.filter((path) => path.startsWith("src/skills/sdlc/adapters/"));
  const {
    mandatory,
    atomic: atomicScenarios,
    adapters: adapterScenarios,
    journeys: journeyScenarios,
    diagnostics: diagnosticScenarios,
    evaluated,
    evaluatedAdapters,
  } = inventory(
    SCENARIOS,
    new Set(atomic.map((path) => basename(path))),
    new Set(flows.map((path) => basename(path))),
    new Set(adapters.map((path) => basename(path))),
  );
  const plural = (n, one, many) => (n === 1 ? one : many);
  const parts = [
    `**${atomicScenarios.length}** across **${evaluated.size}** atomic ${plural(evaluated.size, "skill", "skills")}`,
    ...(adapterScenarios.length > 0
      ? [`**${adapterScenarios.length}** across **${evaluatedAdapters.size}** ${plural(evaluatedAdapters.size, "adapter", "adapters")}`]
      : []),
    `**${journeyScenarios.length}** workflow ${plural(journeyScenarios.length, "journey", "journeys")}`,
  ];
  const stats = [
    "<!-- stats:start -->",
    "",
    `**${skills.length}** published skills, including **${atomic.length}** atomic ${plural(atomic.length, "skill", "skills")}, **${flows.length}** ${plural(flows.length, "flow", "flows")} and **${adapters.length}** ${plural(adapters.length, "adapter", "adapters")}.`,
    "",
    `**Evaluation inventory** · **${mandatory.length}** mandatory scenarios (${parts.join(" + ")}; **${diagnosticScenarios.length}** separate diagnostic). Listing or planning scenarios runs no model.`,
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
