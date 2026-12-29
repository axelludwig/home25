// Fabrique les icônes fixes de `public/` à partir des images de l'icône animée
// (`src/app/core/favicon/favicon-frames.ts`). Elles servent avant le démarrage de l'application et
// là où l'icône ne s'anime pas (Safari, favoris, écran d'accueil du téléphone).
//
//   npm run favicon        (Node 22.18 ou plus récent : il lit le TypeScript tel quel)
//
// Sorties : favicon.svg (jour), favicon-night.svg (nuit), favicon.ico (16, 32 et 48 px),
// apple-touch-icon.png (180 px, sans coins arrondis : iOS les arrondit lui-même).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { CORNER, GRID, frame, frameSvg } from '../src/app/core/favicon/favicon-frames.ts';

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const DAY = 'open';
const NIGHT = 'sleep2';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Pixels RGBA de l'image à `size` px de côté, lissés par 4 × 4 points par pixel. */
function rasterize(name, size, { square = false } = {}) {
  const { background, layers } = frame(name);
  const fills = layers.map(({ cells, color, opacity }) => ({
    cells: new Set(cells.map(([x, y]) => `${x},${y}`)),
    color: rgb(color),
    opacity
  }));
  const back = rgb(background);
  const inTile = (u, v) => {
    if (square) return true;
    const dx = Math.max(CORNER - u, u - (GRID - CORNER), 0);
    const dy = Math.max(CORNER - v, v - (GRID - CORNER), 0);
    return dx * dx + dy * dy <= CORNER * CORNER;
  };
  const SUB = 4;
  const pixels = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0];
      let covered = 0;
      for (let sy = 0; sy < SUB; sy++) {
        for (let sx = 0; sx < SUB; sx++) {
          const u = ((px + (sx + 0.5) / SUB) * GRID) / size;
          const v = ((py + (sy + 0.5) / SUB) * GRID) / size;
          if (!inTile(u, v)) continue;
          let color = back;
          const key = `${Math.floor(u)},${Math.floor(v)}`;
          for (const fill of fills) {
            if (fill.cells.has(key)) {
              color = color.map((c, i) => c + (fill.color[i] - c) * fill.opacity);
            }
          }
          color.forEach((c, i) => (sum[i] += c));
          covered++;
        }
      }
      const at = (py * size + px) * 4;
      if (covered) {
        sum.forEach((c, i) => (pixels[at + i] = Math.round(c / covered)));
        pixels[at + 3] = Math.round((255 * covered) / (SUB * SUB));
      }
    }
  }
  return pixels;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buffer) => {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function png(pixels, size) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8 bits par couche, RGBA
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    pixels.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/** Un .ico qui contient un PNG par taille. */
function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, data }) => {
    const entry = Buffer.alloc(16);
    entry.set([size, size, 0, 0], 0);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map(({ data }) => data)]);
}

const files = {
  'favicon.svg': frameSvg(DAY) + '\n',
  'favicon-night.svg': frameSvg(NIGHT) + '\n',
  'favicon.ico': ico([16, 32, 48].map((size) => ({ size, data: png(rasterize(DAY, size), size) }))),
  'apple-touch-icon.png': png(rasterize(DAY, 180, { square: true }), 180)
};
for (const [name, content] of Object.entries(files)) {
  writeFileSync(join(publicDir, name), content);
  console.log(name, content.length, 'octets');
}
