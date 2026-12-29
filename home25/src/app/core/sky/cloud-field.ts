/**
 * Nappe de nuages : un bruit de valeur lissé, et l'étalonnage qui fait correspondre
 * la surface couverte au pourcentage de couverture nuageuse.
 */

const mod = (a: number, p: number) => ((a % p) + p) % p;

function hash(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}

/** Bruit entre 0 et 1. Avec `period`, il boucle en x toutes les `period` unités. */
function noise(x: number, y: number, period = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = period ? mod(ix, period) : ix;
  const x1 = period ? mod(ix + 1, period) : ix + 1;
  const a = hash(x0, iy);
  const b = hash(x1, iy);
  const c = hash(x0, iy + 1);
  const d = hash(x1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Deux octaves de bruit. `period` doit être entier pour que la boucle soit sans couture. */
export function clouds(x: number, y: number, period = 0): number {
  return noise(x, y, period) * 0.65 + noise(x * 2 + 7, y * 2.1 + 3.1, period * 2) * 0.35;
}

/**
 * Deux couches qui glissent à des vitesses différentes (`x1` et `x2`) : la forme des
 * nuages évolue pendant qu'ils avancent.
 */
export function cloudField(x1: number, x2: number, y: number): number {
  return 0.62 * clouds(x1, y) + 0.38 * clouds(x2 * 1.9 + 31.7, y * 1.9 + 12.3);
}

const BINS = 512;
const histogram = new Uint32Array(BINS);

/**
 * Pour chaque part demandée (0 à 1), le seuil au-dessus duquel se trouve exactement cette
 * part des `count` premières valeurs. Seuil hors d'atteinte pour 0, sous tout pour 1.
 */
export function thresholds(values: Float32Array, count: number, shares: number[]): number[] {
  histogram.fill(0);
  for (let i = 0; i < count; i++) {
    histogram[Math.min(BINS - 1, Math.floor(values[i] * BINS))]++;
  }
  return shares.map((share) => {
    if (share <= 0) {
      return 2;
    }
    if (share >= 1) {
      return -1;
    }
    const target = share * count;
    let seen = 0;
    for (let bin = BINS - 1; bin >= 0; bin--) {
      if (seen + histogram[bin] >= target) {
        return (bin + 1 - (target - seen) / histogram[bin]) / BINS;
      }
      seen += histogram[bin];
    }
    return -1;
  });
}
