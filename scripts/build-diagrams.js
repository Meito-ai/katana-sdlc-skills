#!/usr/bin/env node
// Linear lanes use [role, action, caption]. Branching panels add local x, y and width
// before each step, SVG paths for branches and [x, y, text] annotations.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { findSkills } from "./sync-readme.js";

const source = "docs/diagrams/workflows.json";
const diagrams = JSON.parse(readFileSync(source, "utf8"));
// Decode panel steps once for both rendering and coverage checks.
for (const diagram of Object.values(diagrams)) {
  for (const panel of diagram.panels ?? []) {
    panel.steps = panel.steps.map(([x, y, width, role, action, caption]) => ({ x, y, width, role, action, caption }));
  }
}

const xml = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

// Shape, border and captions supplement the colors from the workflow sketch.
const style = `
  text { font-family: Arial, Helvetica, sans-serif; fill: #202833; }
  .canvas { fill: #fff; }
  .line { stroke: #4c5c70; stroke-width: 2; fill: none; }
  .stage { fill: #e9ecef; stroke: #59697b; }
  .skill { fill: #dbeafe; stroke: #215893; }
  .human { fill: #ffe5cc; stroke: #ad4208; }
  .check, .utility { fill: #fff; stroke: #58697e; }
  .outcome { fill: #e2f5e9; stroke: #187048; }
  .external { fill: #f3edfc; stroke: #6c409b; stroke-dasharray: 9 6; }
  @media (prefers-color-scheme: dark) {
    text { fill: #f4f5fa; }
    .canvas { fill: #0d1117; }
    .line { stroke: #bbc1d2; }
    .stage { fill: #222934; stroke: #8993a4; }
    .skill { fill: #153659; stroke: #80bafd; }
    .human { fill: #4a2c17; stroke: #ffac78; }
    .check, .utility { fill: #111720; stroke: #a8b6c8; }
    .outcome { fill: #123f2b; stroke: #69d69d; }
    .external { fill: #34295d; stroke: #c8adff; }
  }`;

function label(x, y, text, size = 18, bold = false) {
  return `<text x="${x}" y="${y}" font-size="${size}"${bold ? ' font-weight="bold"' : ""}>${xml(text)}</text>`;
}

function box(role, x, y, width, height, radius = 0) {
  return `<rect class="${role}" x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" stroke-width="2"/>`;
}

function step({ x, y, width, role, action, caption }, compact = false) {
  const radius = { stage: 0, utility: 0, skill: 10, outcome: 24, external: 10, human: 6, check: 16 }[role] ?? 8;
  return [
    box(role, x, y, width, compact ? 74 : 64, radius),
    label(x + 12, y + (compact ? 30 : 26), action, compact ? 19 : 20, true),
    label(x + 12, y + (compact ? 54 : 51), caption, compact ? 16 : 18),
  ].join("\n");
}

function connectors({ arrows, notes = [] }) {
  return [
    ...arrows.map((d) => `<path class="line" d="${d}" marker-end="url(#arrow)"/>`),
    ...notes.map(([x, y, text]) => label(x, y, text)),
  ].join("\n");
}

function lane([heading, ...steps], y) {
  const content = [box("stage", 1, 1, 658, 134), label(16, 34, heading, 21, true)];
  const gap = 26;
  const width = (660 - 2 * 16 - gap * (steps.length - 1)) / steps.length;
  steps.forEach(([role, action, caption], i) => {
    const x = 16 + (width + gap) * i;
    if (i) content.push(connectors({ arrows: [`M${x - gap + 5} 84 h${gap - 10}`] }));
    content.push(step({ x, y: 47, width, role, action, caption }, true));
  });
  return `<g transform="translate(0 ${y})">\n${content.join("\n")}\n</g>`;
}

function panel({ heading, hint, bounds: [x, y, width, height], steps, arrows, notes }, compact) {
  const hintX = Math.max(310, 18 + heading.length * 14 + 28);
  const content = [
    box("stage", 0, 0, width, height),
    label(18, 34, heading, compact ? 21 : 26, true),
    hint ? label(hintX, 33, hint, 20) : "",
    ...steps.map((node) => step(node, compact)),
    connectors({ arrows, notes }),
  ];
  return `<g transform="translate(${x} ${y})">\n${content.join("\n")}\n</g>`;
}

function mapLegend(map) {
  const legend = { stage: "Stage", skill: "Katana skill", human: "Human decision", outcome: "Outcome", check: "Check or action", external: "Upstream skill" };
  const content = [label(12, 40, map.title, 36, true), label(12, 74, map.summary, 22)];
  Object.entries(legend).forEach(([role, title], index) => {
    const x = 12 + 300 * index;
    content.push(box(role, x, 92, 24, 21, role === "stage" ? 0 : 5), label(x + 36, 110, title, 20));
  });
  return content.join("\n");
}

function render(diagram) {
  const { title, summary, lanes = [], panels = [], width = 660 } = diagram;
  const laneHeight = lanes.length * 148 - 12;
  const height = diagram.height ?? laneHeight;
  const content = [];
  if (diagram === diagrams.map) content.push(mapLegend(diagram));
  for (const item of panels) content.push(panel(item, diagram !== diagrams.map));
  if (panels.length) content.push(connectors(diagram));
  const offset = height - laneHeight;
  lanes.forEach((row, index) => content.push(lane(row, offset + index * 148)));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title summary">
<title id="title">${xml(title)}</title>
<desc id="summary">${xml(summary)}</desc>
<style>${style}
</style>
<defs><marker id="arrow" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="7" markerHeight="7" orient="auto">
<path class="line" d="M1 1 L10 6 L1 11"/>
</marker></defs>
<rect class="canvas" width="100%" height="100%"/>
${content.join("\n")}
</svg>\n`;
}

const check = process.argv.includes("--check");
for (const name of Object.keys(diagrams)) {
  const path = `docs/diagrams/${name}.svg`;
  const svg = render(diagrams[name]);
  if (name === "map") {
    const labels = new Set(diagrams.map.panels.flatMap(({ heading, steps }) =>
      [heading, ...steps.map(({ action }) => action)]
    ));
    for (const skill of findSkills("src/skills/sdlc")) {
      if (labels.has(basename(skill))) continue;
      console.error(`${skill} is missing from the full map. Add a named step or lane to ${source}.`);
      process.exitCode = 1;
    }
  }
  if (existsSync(path) && readFileSync(path, "utf8") === svg) continue;
  if (check) {
    console.error(`${path} is missing or stale. Run node scripts/build-diagrams.js.`);
    process.exitCode = 1;
  } else {
    writeFileSync(path, svg);
  }
}
