import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

import { composeSocial, encodePng, parseArt, rasterize, renderSvg, renderText } from '../../scripts/build-art.js';

const TINY = `# a comment
R #a80020
K #000000

.RK
KR.
`;

describe('parseArt', () => {
  test('reads the palette header and the character rows', () => {
    const art = parseArt(TINY);

    assert.equal(art.width, 3);
    assert.equal(art.height, 2);
    assert.deepEqual(art.rows, ['.RK', 'KR.']);
    assert.equal(art.palette.get('R'), '#a80020');
    assert.equal(art.palette.get('K'), '#000000');
  });

  test('rejects a row of another width, naming its line', () => {
    assert.throws(() => parseArt('R #a80020\n\nRR\nR\n'), /line 4: 1 cells, expected 2/);
  });

  test('rejects a character the palette does not define, naming its line', () => {
    assert.throws(() => parseArt('R #a80020\n\nRR\nRX\n'), /line 4: "X" is not in the palette/);
  });
});

describe('renderSvg', () => {
  test('draws each cell as a crisp rect, grouped by colour, with transparent cells left out', () => {
    assert.equal(
      renderSvg(parseArt(TINY)),
      [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2" width="24" height="16" shape-rendering="crispEdges">',
        '<g fill="#a80020"><rect x="1" y="0" width="1" height="1"/><rect x="1" y="1" width="1" height="1"/></g>',
        '<g fill="#000000"><rect x="2" y="0" width="1" height="1"/><rect x="0" y="1" width="1" height="1"/></g>',
        '</svg>',
        '',
      ].join('\n')
    );
  });

  test('merges a horizontal run of one colour into a single rect', () => {
    const svg = renderSvg(parseArt('R #a80020\n\nRRR.R\n'));
    assert.match(svg, /<rect x="0" y="0" width="3" height="1"\/><rect x="4" y="0" width="1" height="1"\/>/);
  });

  test('carries an accessible title when one is given', () => {
    const svg = renderSvg(parseArt(TINY), { title: 'Pixel samurai & goo' });
    assert.match(svg, /role="img" aria-labelledby="title"><title id="title">Pixel samurai &amp; goo<\/title>/);
  });
});

/** The chunks of a PNG, each checked against its CRC. */
function readPng(buffer) {
  assert.deepEqual([...buffer.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunks = [];
  for (let at = 8; at < buffer.length; ) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString('latin1', at + 4, at + 8);
    const data = buffer.subarray(at + 8, at + 8 + length);
    assert.equal(buffer.readUInt32BE(at + 8 + length), crc32(buffer.subarray(at + 4, at + 8 + length)), `${type} CRC`);
    chunks.push({ type, data });
    at += 12 + length;
  }
  return chunks;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])));
  return Buffer.concat([head, data, crc]);
}

describe('encodePng', () => {
  test('writes an 8-bit RGBA PNG whose rows inflate back to the pixels', () => {
    const rgba = Uint8Array.from([255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 255, 255, 1, 2, 3, 4]);
    const chunks = readPng(encodePng({ width: 2, height: 2, rgba }));

    assert.deepEqual(chunks.map((c) => c.type), ['IHDR', 'IDAT', 'IEND']);
    const ihdr = chunks[0].data;
    assert.deepEqual([ihdr.readUInt32BE(0), ihdr.readUInt32BE(4), ihdr[8], ihdr[9]], [2, 2, 8, 6]);
    assert.deepEqual(
      [...inflateSync(chunks[1].data)],
      [0, 255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 255, 255, 1, 2, 3, 4]
    );
  });
});

describe('renderText', () => {
  test('sets text in the 5x7 font, one blank column between glyphs', () => {
    assert.deepEqual(renderText('ka-'), [
      '#................',
      '#................',
      '#..#...###.......',
      '#.#.......#..###.',
      '##.....####......',
      '#.#...#...#......',
      '#..#...####......',
    ]);
  });

  test('has the capitals of the banner\'s "AI SLOP" tag', () => {
    assert.deepEqual(renderText('AIS'), [
      '.###...###...####',
      '#...#...#...#....',
      '#...#...#...#....',
      '#####...#....###.',
      '#...#...#.......#',
      '#...#...#.......#',
      '#...#..###..####.',
    ]);
  });

  test('rejects a character the font has no glyph for', () => {
    assert.throws(() => renderText('a!'), /no glyph for "!"/);
  });
});

describe('composeSocial', () => {
  const BANNER = `K #000000
N #4428bc
G #00a844
W #fcfcfc
Y #f8b800

KKKKKKKKKKKKKKKKKKKKKKKK
KNNNNNNNNNNNNNNNNNNNNNNK
KNNNYNNNNNNNNNNNNNNNNNNK
KGGGGGGGGGGGGGGGGGGGGGGK
KGGGGGGGGGGGGGGGGGGGGGGK
KGGGGGGGGGGGGGGGGGGGGGGK
KGGGGGGGGGGGGGGGGGGGGGGK
KGGGGGGGGGGGGGGGGGGGGGGK
KGGGGGGGGGGGGGGGGGGGGGGK
KKKKKKKKKKKKKKKKKKKKKKKK
`;

  test('extends the banner to 2:1 with sky above and ground below, the text centred in the ground', () => {
    const social = composeSocial(parseArt(BANNER), { text: 'i', ink: 'W' });

    assert.deepEqual(social.rows, [
      'KKKKKKKKKKKKKKKKKKKKKKKK',
      'KNNNNNNNNNNNNNNNNNNNNNNK',
      'KNNNNNNNNNNNNNNNNNNNNNNK',
      'KNNNYNNNNNNNNNNNNNNNNNNK',
      'KGGGGGGGGGGWGGGGGGGGGGGK',
      'KGGGGGGGGGGGGGGGGGGGGGGK',
      'KGGGGGGGGGWWGGGGGGGGGGGK',
      'KGGGGGGGGGGWGGGGGGGGGGGK',
      'KGGGGGGGGGGWGGGGGGGGGGGK',
      'KGGGGGGGGGGWGGGGGGGGGGGK',
      'KGGGGGGGGGWWWGGGGGGGGGGK',
      'KKKKKKKKKKKKKKKKKKKKKKKK',
    ]);
    assert.deepEqual([social.width, social.height], [24, 12]);
    assert.equal(social.palette.get('W'), '#fcfcfc');
  });

  test('refuses text that does not fit the ground band', () => {
    assert.throws(() => composeSocial(parseArt(BANNER), { text: 'katana', ink: 'W' }), /does not fit/);
  });
});

describe('build-art CLI', () => {
  const SCRIPT_PATH = new URL('../../scripts/build-art.js', import.meta.url).pathname;
  const frame = 'K'.repeat(128);
  const inner = (char) => `K${char.repeat(126)}K`;
  const BANNER_SOURCE = [
    'K #000000', 'N #4428bc', 'G #00a844', 'W #fcfcfc', '',
    frame, ...Array(39).fill(inner('N')), ...Array(7).fill(inner('G')), frame, '',
  ].join('\n');

  function createRepo() {
    const repo = mkdtempSync(join(tmpdir(), 'build-art-'));
    mkdirSync(join(repo, 'docs/assets/src'), { recursive: true });
    writeFileSync(join(repo, 'docs/assets/src/logo.txt'), 'K #000000\nN #4428bc\n\n.KK.\nKNNK\n');
    writeFileSync(join(repo, 'docs/assets/src/banner.txt'), BANNER_SOURCE);
    return repo;
  }
  const run = (repo, ...args) => spawnSync('node', [SCRIPT_PATH, ...args], { cwd: repo, encoding: 'utf8' });

  test('writes both SVGs and a 1280x640 social preview from the sources', () => {
    const repo = createRepo();
    assert.equal(run(repo).status, 0);

    assert.match(readFileSync(join(repo, 'docs/assets/logo.svg'), 'utf8'), /^<svg [^>]*viewBox="0 0 4 2"/);
    assert.match(readFileSync(join(repo, 'docs/assets/banner.svg'), 'utf8'), /^<svg [^>]*viewBox="0 0 128 48"/);
    const ihdr = readPng(readFileSync(join(repo, 'docs/assets/social-preview.png')))[0].data;
    assert.deepEqual([ihdr.readUInt32BE(0), ihdr.readUInt32BE(4)], [1280, 640]);
  });

  test('--check passes on fresh output and fails, naming the file, once a source drifts', () => {
    const repo = createRepo();
    run(repo);
    assert.equal(run(repo, '--check').status, 0);

    writeFileSync(join(repo, 'docs/assets/src/logo.txt'), 'K #000000\nN #4428bc\n\nKKKK\nKNNK\n');
    const result = run(repo, '--check');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /docs\/assets\/logo\.svg/);
    assert.doesNotMatch(result.stderr, /banner\.svg/);
    assert.match(readFileSync(join(repo, 'docs/assets/logo.svg'), 'utf8'), /<rect x="1" y="0" width="2"/);
  });

  test('checking and refreshing keep a pixel-identical PNG from another zlib build', () => {
    const repo = createRepo();
    run(repo);
    const path = join(repo, 'docs/assets/social-preview.png');
    const recompressed = readPng(readFileSync(path)).map(({ type, data }) =>
      chunk(type, type === 'IDAT' ? deflateSync(inflateSync(data), { level: 1 }) : data)
    );
    const png = Buffer.concat([readFileSync(path).subarray(0, 8), ...recompressed]);
    assert.notDeepEqual(png, readFileSync(path));
    writeFileSync(path, png);

    assert.equal(run(repo, '--check').status, 0);
    assert.equal(run(repo).status, 0);
    assert.ok(readFileSync(path).equals(png), 'a refresh should preserve the committed encoding');
  });

  test('--check names an output that was never built', () => {
    const repo = createRepo();
    const result = run(repo, '--check');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /social-preview\.png/);
  });
});

describe('rasterize', () => {
  test('paints each cell as a scale-by-scale block, transparent where the cell is', () => {
    const image = rasterize(parseArt(TINY), 2);
    const pixel = (x, y) => [...image.rgba.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];

    assert.deepEqual([image.width, image.height], [6, 4]);
    assert.deepEqual(pixel(0, 0), [0, 0, 0, 0]);
    assert.deepEqual(pixel(3, 1), [0xa8, 0x00, 0x20, 255]);
    assert.deepEqual(pixel(5, 0), [0, 0, 0, 255]);
    assert.deepEqual(pixel(1, 3), [0, 0, 0, 255]);
    assert.deepEqual(pixel(5, 3), [0, 0, 0, 0]);
  });
});
