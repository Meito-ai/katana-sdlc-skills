import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

// Public guides tracked alongside the README. Historical research keeps its original pins.
export const guides = ["README.md", "docs/setup.md", "docs/atomic-skills.md", "docs/orchestration.md"];

// Keep line numbers for diagnostics, ignoring examples inside fenced code blocks.
export function outsideFences(lines) {
  let fence;
  return lines.map((line) => {
    const ticks = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (ticks?.startsWith(fence) && line.trim() === ticks) fence = null;
      return "";
    }
    if (ticks) fence = ticks;
    return ticks ? "" : line;
  });
}

function prose(file) {
  return outsideFences(readFileSync(file, "utf8").split(/\r?\n/)).map((line) => line.replace(/<!--.*?-->/g, ""));
}

// GitHub-style anchors for the ATX headings used in these guides.
function anchors(file) {
  const ids = new Set();
  for (const line of prose(file)) {
    if (!/^#{1,6} /.test(line)) continue;
    const slug = line.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/^#+ /, "").trim()
      .toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, "").replaceAll(" ", "-");
    let id = slug;
    for (let n = 1; ids.has(id); n++) id = slug + "-" + n;
    ids.add(id);
  }
  return ids;
}

export function checkLinks(root = ".") {
  const problems = [];
  const headings = new Map();
  for (const file of guides) {
    if (!existsSync(join(root, file))) {
      problems.push(file + " is missing.");
      continue;
    }
    prose(join(root, file)).forEach((line, i) => {
      for (const match of line.matchAll(/\]\(<?([^\s)>]+)>?(?:\s+"[^"]*")?\)|(?:src|href)=["']([^"']+)["']|^\s*\[[^\]]+\]:\s*<?([^\s>]+)/g)) {
        const url = match[1] ?? match[2] ?? match[3];
        if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(url)) continue;
        const [path, fragment] = url.split("#");
        const local = normalize(path ? join(dirname(file), decodeURIComponent(path.split("?")[0])) : file);
        const target = join(root, local);
        const problem = `${file}:${i + 1} broken link ${url}`;
        if (local.startsWith("../") || !existsSync(target)) {
          problems.push(problem);
        } else if (fragment && target.endsWith(".md") && statSync(target).isFile()) {
          if (!headings.has(target)) headings.set(target, anchors(target));
          if (!headings.get(target).has(decodeURIComponent(fragment))) problems.push(problem);
        }
      }
    });
  }
  return problems;
}
