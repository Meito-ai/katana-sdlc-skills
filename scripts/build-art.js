#!/usr/bin/env node
/**
 * Builds the pixel art under docs/assets/ from its text sources in docs/assets/src/:
 * logo.svg and banner.svg cell for cell, and social-preview.png, the banner
 * extended to 1280x640 with the repo's name set beneath it.
 *
 * Dependency-free, PNG included (zlib is built in), so CI needs no renderer.
 * Run with --check to verify instead of write (used in CI).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { crc32, deflateSync, inflateSync } from "node:zlib";

const PALETTE_LINE = /^([^.\s])\s+(#[0-9a-fA-F]{6})$/;

/**
 * A source is a palette header (`R #a80020`, one colour per line), then one
 * line per pixel row, one character per cell; `.` is transparent. Lines that
 * start with `#` are comments, and blank lines are skipped.
 */
export function parseArt(text) {
  const palette = new Map();
  const rows = [];
  text.split("\n").forEach((raw, index) => {
    const line = raw.trimEnd();
    if (line === "" || line.startsWith("#")) return;
    const colour = rows.length === 0 && line.match(PALETTE_LINE);
    if (colour) {
      palette.set(colour[1], colour[2].toLowerCase());
      return;
    }
    const where = `line ${index + 1}`;
    if (rows.length > 0 && line.length !== rows[0].length) {
      throw new Error(`${where}: ${line.length} cells, expected ${rows[0].length}`);
    }
    const unknown = [...line].find((c) => c !== "." && !palette.has(c));
    if (unknown) throw new Error(`${where}: "${unknown}" is not in the palette`);
    rows.push(line);
  });
  return { palette, rows, width: rows[0]?.length ?? 0, height: rows.length };
}

/**
 * A hand-drawn 5x7 pixel font: lowercase letters with no descenders, the
 * capitals the art uses, `-` and space. Each glyph is seven rows of five cells; `#` is ink.
 */
const FONT = {
  a: [".....", ".....", ".###.", "....#", ".####", "#...#", ".####"],
  b: ["#....", "#....", "####.", "#...#", "#...#", "#...#", "####."],
  c: [".....", ".....", ".####", "#....", "#....", "#....", ".####"],
  d: ["....#", "....#", ".####", "#...#", "#...#", "#...#", ".####"],
  e: [".....", ".....", ".###.", "#...#", "#####", "#....", ".####"],
  f: ["..##.", ".#...", "####.", ".#...", ".#...", ".#...", ".#..."],
  g: [".....", ".####", "#...#", "#...#", ".####", "....#", ".###."],
  h: ["#....", "#....", "####.", "#...#", "#...#", "#...#", "#...#"],
  i: ["..#..", ".....", ".##..", "..#..", "..#..", "..#..", ".###."],
  j: ["...#.", ".....", "..##.", "...#.", "...#.", "#..#.", ".##.."],
  k: ["#....", "#....", "#..#.", "#.#..", "##...", "#.#..", "#..#."],
  l: [".##..", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  m: [".....", ".....", "##.#.", "#.#.#", "#.#.#", "#.#.#", "#.#.#"],
  n: [".....", ".....", "####.", "#...#", "#...#", "#...#", "#...#"],
  o: [".....", ".....", ".###.", "#...#", "#...#", "#...#", ".###."],
  p: [".....", "####.", "#...#", "#...#", "####.", "#....", "#...."],
  q: [".....", ".####", "#...#", "#...#", ".####", "....#", "....#"],
  r: [".....", ".....", "#.##.", "##..#", "#....", "#....", "#...."],
  s: [".....", ".....", ".####", "#....", ".###.", "....#", "####."],
  t: [".#...", ".#...", "####.", ".#...", ".#...", ".#..#", "..##."],
  u: [".....", ".....", "#...#", "#...#", "#...#", "#..##", ".##.#"],
  v: [".....", ".....", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  w: [".....", ".....", "#...#", "#...#", "#.#.#", "#.#.#", ".#.#."],
  x: [".....", ".....", "#...#", ".#.#.", "..#..", ".#.#.", "#...#"],
  y: [".....", "#...#", "#...#", "#...#", ".####", "....#", ".###."],
  z: [".....", ".....", "#####", "...#.", "..#..", ".#...", "#####"],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  "-": [".....", ".....", ".....", ".###.", ".....", ".....", "....."],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
};

/** `text` set in the 5x7 font: seven rows, `#` for ink, one blank column between glyphs. */
export function renderText(text) {
  const glyphs = [...text].map((char) => {
    if (!FONT[char]) throw new Error(`the 5x7 font has no glyph for "${char}"`);
    return FONT[char];
  });
  return FONT.a.map((_, row) => glyphs.map((glyph) => glyph[row]).join("."));
}

/**
 * The framed banner extended to 2:1: plain sky rows above the scene, plain
 * ground rows below it, and `text` in the 5x7 font, in the `ink` colour,
 * centred in the ground band. The sky takes the colour of the banner's first
 * cell inside the frame, the ground that of its last.
 */
export function composeSocial(banner, { text, ink }) {
  const { rows, width, height } = banner;
  const frame = rows[0][0];
  const plain = (char) => frame + char.repeat(width - 2) + frame;
  const skyRow = plain(rows[1][1]);
  const groundRow = plain(rows[height - 2][1]);
  const extra = Math.max(0, width / 2 - height);
  const sky = Math.floor(extra / 2);
  const ground = extra - sky;

  const out = [rows[0], ...Array(sky).fill(skyRow), ...rows.slice(1, -1), ...Array(ground).fill(groundRow), rows[height - 1]];
  let band = 0;
  while (out[out.length - 2 - band] === groundRow) band += 1;

  const lettering = renderText(text);
  const left = Math.floor((width - lettering[0].length) / 2);
  if (lettering.length > band || left < 1) {
    throw new Error(`"${text}" does not fit the ${width - 2}x${band} ground band`);
  }
  const top = out.length - 1 - band + Math.floor((band - lettering.length) / 2);
  lettering.forEach((line, i) => {
    const row = [...out[top + i]];
    [...line].forEach((cell, x) => { if (cell === "#") row[left + x] = ink; });
    out[top + i] = row.join("");
  });
  return { palette: banner.palette, rows: out, width, height: out.length };
}

/** The art as RGBA pixels, each cell a `scale` x `scale` block. */
export function rasterize(art, scale) {
  const width = art.width * scale;
  const height = art.height * scale;
  const rgba = new Uint8Array(width * height * 4);
  art.rows.forEach((row, cy) => {
    [...row].forEach((char, cx) => {
      if (char === ".") return;
      const hex = art.palette.get(char);
      const colour = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(255);
      for (let y = cy * scale; y < (cy + 1) * scale; y += 1) {
        for (let x = cx * scale; x < (cx + 1) * scale; x += 1) rgba.set(colour, (y * width + x) * 4);
      }
    });
  });
  return { width, height, rgba };
}

function pngChunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])));
  return Buffer.concat([head, data, crc]);
}

/** An 8-bit RGBA PNG of `rgba` (width * height * 4 bytes, rows top to bottom). */
export function encodePng({ width, height, rgba }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // bit depth 8, colour type RGBA, deflate, no filter method, no interlace
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1); // filter byte 0: none
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Pixels per cell at the SVG's intrinsic size; a viewer scales it freely. */
const SVG_CELL = 8;

const escapeXml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The art as an SVG of crisp rects: one per horizontal run of a colour, grouped by colour. */
export function renderSvg(art, { title } = {}) {
  const runs = new Map([...art.palette.keys()].map((c) => [c, []]));
  art.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      let end = x + 1;
      while (row[end] === row[x]) end += 1;
      if (row[x] !== ".") runs.get(row[x]).push(`<rect x="${x}" y="${y}" width="${end - x}" height="1"/>`);
      x = end;
    }
  });
  const a11y = title ? ` role="img" aria-labelledby="title"><title id="title">${escapeXml(title)}</title` : "";
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${art.width} ${art.height}" ` +
      `width="${art.width * SVG_CELL}" height="${art.height * SVG_CELL}" shape-rendering="crispEdges"${a11y}>`,
  ];
  for (const [char, rects] of runs) {
    if (rects.length) lines.push(`<g fill="${art.palette.get(char)}">${rects.join("")}</g>`);
  }
  lines.push("</svg>", "");
  return lines.join("\n");
}

const SRC = "docs/assets/src";
const OUT = "docs/assets";
const SOCIAL_WIDTH = 1280;
const SOCIAL_TEXT = "katana-sdlc-skills";
const SOCIAL_INK = "W"; // the banner palette's white

/** Every output, by repo-relative path, built from the sources under `root`. */
export function build(root) {
  const read = (name) => parseArt(readFileSync(join(root, SRC, name), "utf8"));
  const logo = read("logo.txt");
  const banner = read("banner.txt");
  if (!banner.palette.has(SOCIAL_INK)) throw new Error(`banner.txt: the palette needs "${SOCIAL_INK}" for the social preview's text`);
  const social = composeSocial(banner, { text: SOCIAL_TEXT, ink: SOCIAL_INK });
  const scale = SOCIAL_WIDTH / social.width;
  if (!Number.isInteger(scale)) throw new Error(`banner.txt: ${social.width} cells do not divide ${SOCIAL_WIDTH}px`);
  return new Map([
    [`${OUT}/logo.svg`, renderSvg(logo, { title: "katana-sdlc-skills: a pixel samurai" })],
    [`${OUT}/banner.svg`, renderSvg(banner, { title: "Pixel samurai slicing through AI slop" })],
    [`${OUT}/social-preview.png`, encodePng(rasterize(social, scale))],
  ]);
}

/** A PNG's header and inflated image data: equal for equal pixels, whichever zlib compressed them. */
function pngPixels(png) {
  const header = [];
  const data = [];
  for (let at = 8; at + 8 <= png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") header.push(body);
    if (type === "IDAT") data.push(body);
    at += 12 + length;
  }
  return Buffer.concat([...header, inflateSync(Buffer.concat(data))]);
}

/** Whether the file on disk holds `fresh`; a PNG is compared by its pixels, not its compressed bytes. */
function upToDate(file, fresh) {
  if (!existsSync(file)) return false;
  const current = readFileSync(file);
  if (!file.endsWith(".png")) return current.equals(fresh);
  try {
    return pngPixels(current).equals(pngPixels(fresh));
  } catch {
    return false;
  }
}

function main() {
  const check = process.argv.includes("--check");
  const root = process.cwd();
  const stale = [];
  for (const [path, content] of build(root)) {
    const file = join(root, path);
    const fresh = Buffer.from(content);
    if (upToDate(file, fresh)) continue;
    if (check) {
      stale.push(path);
    } else {
      writeFileSync(file, fresh);
      console.log(`wrote ${path}`);
    }
  }
  if (stale.length) {
    for (const path of stale) console.error(`✗ ${path} is out of date with ${SRC}/`);
    console.error("Run `npm run art:build` and commit the result.");
    process.exit(1);
  }
  if (check) console.log(`✓ ${OUT}/ matches ${SRC}/`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
