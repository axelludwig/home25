/**
 * Icônes ASCII en volume : chaque icône est un empilement de formes simples,
 * extrudé en plaque, puis tourné, éclairé et tramé en caractères.
 */

type Test = (u: number, v: number) => boolean;
type Layer = [test: Test, fill: string, edge: string];
/** x, y, z, normale (nx, ny, nz), poids de la matière. */
type SurfacePoint = [number, number, number, number, number, number, number];

const rect = (a: number, b: number, c: number, d: number): Test => (u, v) => u >= a && u <= c && v >= b && v <= d;
const disc = (x: number, y: number, r: number): Test => (u, v) => Math.hypot(u - x, v - y) <= r;
const tri = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number): Test => (u, v) => {
  const s = (px: number, py: number, qx: number, qy: number) => (u - qx) * (py - qy) - (px - qx) * (v - qy);
  const d1 = s(ax, ay, bx, by);
  const d2 = s(bx, by, cx, cy);
  const d3 = s(cx, cy, ax, ay);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
};
/** Trait épais entre deux points. */
const seg = (ax: number, ay: number, bx: number, by: number, width: number): Test => (u, v) => {
  const t = Math.max(0, Math.min(1, ((u - ax) * (bx - ax) + (v - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
  return Math.hypot(u - ax - t * (bx - ax), v - ay - t * (by - ay)) <= width;
};
const ell = (x: number, y: number, rx: number, ry: number): Test => (u, v) => ((u - x) / rx) ** 2 + ((v - y) / ry) ** 2 <= 1;
/** Rectangle aux coins arrondis de rayon r. */
const rrect = (a: number, b: number, c: number, d: number, r: number): Test => (u, v) =>
  rect(a, b, c, d)(u, v) && Math.hypot(Math.max(a + r - u, 0, u - c + r), Math.max(b + r - v, 0, v - d + r)) <= r;
const any = (...tests: Test[]): Test => (u, v) => tests.some((t) => t(u, v));
const cut = (a: Test, b: Test): Test => (u, v) => a(u, v) && !b(u, v);

const ICONS: Record<string, Layer[]> = {
  cloud: [[any(disc(0.33, 0.58, 0.19), disc(0.53, 0.44, 0.25), disc(0.73, 0.6, 0.17), rect(0.33, 0.6, 0.73, 0.77)), '·', '#']],
  // Disquette : coin coupé, volet métallique, étiquette.
  download: [
    [cut(rect(0.16, 0.1, 0.84, 0.9), (u, v) => u - v > 0.6), ':', '#'],
    [rect(0.32, 0.1, 0.66, 0.36), ' ', '='],
    [rect(0.54, 0.15, 0.6, 0.31), '#', '#'],
    [rect(0.27, 0.52, 0.73, 0.9), ' ', '='],
    [rect(0.34, 0.62, 0.66, 0.66), '-', '-'],
    [rect(0.34, 0.74, 0.66, 0.78), '-', '-']
  ],
  // Deux notes liées.
  music: [
    [
      any(
        disc(0.3, 0.76, 0.115),
        disc(0.68, 0.68, 0.115),
        rect(0.37, 0.24, 0.415, 0.76),
        rect(0.75, 0.16, 0.795, 0.68),
        (u, v) => u >= 0.37 && u <= 0.795 && v >= 0.24 - (u - 0.37) * 0.19 && v <= 0.36 - (u - 0.37) * 0.19
      ),
      '=',
      '#'
    ]
  ],
  // Une flèche qui descend, une qui monte.
  torrent: [
    [any(rect(0.25, 0.14, 0.37, 0.58), tri(0.31, 0.88, 0.13, 0.58, 0.49, 0.58)), ':', '#'],
    [any(rect(0.63, 0.42, 0.75, 0.86), tri(0.69, 0.12, 0.51, 0.42, 0.87, 0.42)), ':', '#']
  ],
  // Épingle de carte.
  map: [
    [any(disc(0.5, 0.36, 0.23), tri(0.3, 0.47, 0.7, 0.47, 0.5, 0.9)), ':', '#'],
    [disc(0.5, 0.36, 0.085), ' ', '=']
  ],
  home: [
    [any(tri(0.5, 0.1, 0.1, 0.52, 0.9, 0.52), rect(0.22, 0.5, 0.78, 0.9)), '·', '#'],
    [rect(0.43, 0.62, 0.57, 0.9), ' ', '='],
    [rect(0.62, 0.16, 0.7, 0.36), '#', '#']
  ],
  // Trois baies de disques.
  nas: [
    [any(rect(0.16, 0.14, 0.84, 0.36), rect(0.16, 0.4, 0.84, 0.62), rect(0.16, 0.66, 0.84, 0.88)), ':', '#'],
    [any(disc(0.73, 0.25, 0.035), disc(0.73, 0.51, 0.035), disc(0.73, 0.77, 0.035)), '#', '#'],
    [any(rect(0.24, 0.23, 0.5, 0.27), rect(0.24, 0.49, 0.5, 0.53), rect(0.24, 0.75, 0.5, 0.79)), '-', '-']
  ],
  // Cadenas.
  vault: [
    [cut(any(cut(disc(0.5, 0.4, 0.22), disc(0.5, 0.4, 0.13)), rect(0.28, 0.4, 0.37, 0.5), rect(0.63, 0.4, 0.72, 0.5)), rect(0, 0.5, 1, 1)), '#', '#'],
    [rect(0.22, 0.48, 0.78, 0.9), ':', '#'],
    [any(disc(0.5, 0.64, 0.055), rect(0.48, 0.64, 0.52, 0.78)), ' ', '=']
  ],
  // Presse-papiers et stylo, comme l'emoji : planchette, pince, lignes, stylo posé en biais.
  clipboard: [
    [rect(0.1, 0.16, 0.68, 0.92), ':', '#'],
    [rect(0.27, 0.08, 0.51, 0.24), '#', '#'],
    [any(rect(0.2, 0.38, 0.58, 0.42), rect(0.2, 0.52, 0.58, 0.56), rect(0.2, 0.66, 0.44, 0.7)), '-', '-'],
    [seg(0.9, 0.42, 0.68, 0.74, 0.065), '#', '#'],
    [tri(0.734, 0.777, 0.626, 0.703, 0.6, 0.855), '=', '#']
  ],
  // Deux écrans face à face, reliés par une double flèche.
  p2p: [
    [
      any(
        rect(0.04, 0.3, 0.34, 0.62),
        rect(0.16, 0.62, 0.22, 0.7),
        rect(0.1, 0.7, 0.28, 0.74),
        rect(0.66, 0.3, 0.96, 0.62),
        rect(0.78, 0.62, 0.84, 0.7),
        rect(0.72, 0.7, 0.9, 0.74)
      ),
      ':',
      '#'
    ],
    [any(rect(0.09, 0.35, 0.29, 0.57), rect(0.71, 0.35, 0.91, 0.57)), ' ', '='],
    [any(rect(0.44, 0.43, 0.56, 0.49), tri(0.37, 0.46, 0.45, 0.35, 0.45, 0.57), tri(0.63, 0.46, 0.55, 0.35, 0.55, 0.57)), '#', '#']
  ],
  // Ticket de caisse : bord dentelé, lignes d'articles, total.
  tricount: [
    [
      any(
        rect(0.24, 0.08, 0.76, 0.8),
        tri(0.24, 0.8, 0.37, 0.8, 0.305, 0.92),
        tri(0.37, 0.8, 0.5, 0.8, 0.435, 0.92),
        tri(0.5, 0.8, 0.63, 0.8, 0.565, 0.92),
        tri(0.63, 0.8, 0.76, 0.8, 0.695, 0.92)
      ),
      ':',
      '#'
    ],
    [any(rect(0.32, 0.2, 0.56, 0.24), rect(0.32, 0.32, 0.5, 0.36), rect(0.32, 0.44, 0.58, 0.48)), '-', '-'],
    [any(rect(0.62, 0.2, 0.68, 0.24), rect(0.62, 0.32, 0.68, 0.36), rect(0.62, 0.44, 0.68, 0.48)), '=', '='],
    [rect(0.32, 0.6, 0.68, 0.7), '#', '#']
  ],
  // Discord : silhouette du logo, plus large en bas, épaules en haut, deux pattes
  // séparées par une arche, yeux ovales.
  discord: [
    [
      cut(
        any(
          // Corps en trapèze : étroit aux épaules, large aux pattes.
          (u, v) => v >= 0.24 && v <= 0.84 && Math.abs(u - 0.5) <= 0.25 + ((v - 0.24) / 0.6) * 0.16,
          // Épaules arrondies qui dépassent en haut.
          ell(0.33, 0.265, 0.085, 0.04),
          ell(0.67, 0.265, 0.085, 0.04)
        ),
        any(
          // Creux entre les épaules, arche entre les pattes, bas des pattes en biais.
          ell(0.5, 0.2, 0.07, 0.03),
          ell(0.5, 0.88, 0.17, 0.14),
          tri(0.04, 0.7, 0.04, 0.86, 0.19, 0.86),
          tri(0.96, 0.7, 0.96, 0.86, 0.81, 0.86)
        )
      ),
      ':',
      '#'
    ],
    [any(ell(0.38, 0.52, 0.07, 0.095), ell(0.62, 0.52, 0.07, 0.095)), ' ', '#']
  ],
  // Case cochée.
  todo: [
    [rect(0.18, 0.18, 0.82, 0.82), '·', '#'],
    [any(seg(0.33, 0.52, 0.45, 0.66, 0.045), seg(0.45, 0.66, 0.68, 0.34, 0.045)), '#', '#']
  ],
  // Tête de robot.
  botron: [
    [any(rect(0.22, 0.3, 0.78, 0.84), rect(0.47, 0.16, 0.53, 0.3), disc(0.5, 0.13, 0.06)), ':', '#'],
    [any(disc(0.38, 0.5, 0.065), disc(0.62, 0.5, 0.065)), ' ', '='],
    [rect(0.36, 0.67, 0.64, 0.71), '-', '-']
  ],
  // Écran avec le triangle de lecture.
  plex: [
    [rect(0.1, 0.2, 0.9, 0.8), ':', '#'],
    [tri(0.42, 0.34, 0.42, 0.66, 0.66, 0.5), '#', '#']
  ],
  // Marmite : reprise de l'icône de popotier (web/public/icone.svg) — cuve à fond
  // arrondi, couvercle en barre, bouton, deux poignées pleines.
  marmite: [
    [cut(rect(0.176, 0.391, 0.824, 0.792), any(cut(rect(0.176, 0.591, 0.376, 0.792), disc(0.376, 0.591, 0.2)), cut(rect(0.624, 0.591, 0.824, 0.792), disc(0.624, 0.591, 0.2)))), ':', '#'],
    [any(rrect(0.033, 0.429, 0.166, 0.496, 0.033), rrect(0.834, 0.429, 0.967, 0.496, 0.033)), '=', '#'],
    [rrect(0.119, 0.315, 0.881, 0.401, 0.043), '=', '#'],
    [rrect(0.433, 0.21, 0.567, 0.296, 0.043), '#', '#']
  ],
  // Par défaut : un losange évidé.
  default: [
    [(u, v) => Math.abs(u - 0.5) + Math.abs(v - 0.5) <= 0.4, ':', '#'],
    [(u, v) => Math.abs(u - 0.5) + Math.abs(v - 0.5) <= 0.17, ' ', '=']
  ]
};

const KEYWORDS: [RegExp, string][] = [
  [/clip/, 'clipboard'],
  [/popot|marmite|recette|repas|cuisine/, 'marmite'],
  [/plex|media|film/, 'plex'],
  [/p2p|transfer|share/, 'p2p'],
  [/tricount|compte|split/, 'tricount'],
  [/todo|task/, 'todo'],
  [/botron|^bot/, 'botron'],
  [/cloud|drive/, 'cloud'],
  [/download|dl/, 'download'],
  [/foss|discord/, 'discord'],
  [/music|radio|son/, 'music'],
  [/torrent|seed/, 'torrent'],
  [/map|carte/, 'map'],
  [/home|maison|domo/, 'home'],
  [/nas|stock|storage|server|serveur/, 'nas'],
  [/vault|pass|secret|lock/, 'vault']
];

/** Choisit l'icône d'un lien : son champ `icon` s'il existe, sinon d'après son nom. */
export function iconFor(label: string, explicit?: string): string {
  if (explicit && ICONS[explicit]) {
    return explicit;
  }
  const name = label.toLowerCase();
  return KEYWORDS.find(([pattern]) => pattern.test(name))?.[1] ?? 'default';
}

const WEIGHT: Record<string, number> = { '#': 1, '=': 0.8, '-': 0.8, ':': 0.55, '·': 0.45, ' ': 0.2 };
const RAMP = [' ', '·', ':', ';', '=', '+', '*', '#'];
const THICKNESS = 0.085;
const cache = new Map<string, SurfacePoint[]>();

/** Points de surface de la plaque extrudée : les deux faces et la tranche. */
function surface(name: string, size: number): SurfacePoint[] {
  const key = `${name}:${size}`;
  const known = cache.get(key);
  if (known) {
    return known;
  }

  const chars: (string | null)[][] = Array.from({ length: size }, () => new Array<string | null>(size).fill(null));
  for (const [test, fill, edge] of ICONS[name] ?? ICONS['default']) {
    const inside = (i: number, j: number) =>
      i >= 0 && j >= 0 && i < size && j < size && test((i + 0.5) / size, (j + 0.5) / size);
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        if (inside(i, j)) {
          const border = !inside(i - 1, j) || !inside(i + 1, j) || !inside(i, j - 1) || !inside(i, j + 1);
          chars[j][i] = border ? edge : fill;
        }
      }
    }
  }

  const solid = (i: number, j: number) => (i >= 0 && j >= 0 && i < size && j < size && chars[j][i] !== null ? 1 : 0);
  const points: SurfacePoint[] = [];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      if (!solid(i, j)) {
        continue;
      }
      const x = (i + 0.5) / size - 0.5;
      const y = (j + 0.5) / size - 0.5;
      const weight = WEIGHT[chars[j][i] as string];
      points.push([x, y, THICKNESS, 0, 0, 1, weight], [x, y, -THICKNESS, 0, 0, -1, weight]);

      const gx = solid(i - 1, j) - solid(i + 1, j);
      const gy = solid(i, j - 1) - solid(i, j + 1);
      if (gx || gy) {
        const norm = Math.hypot(gx, gy);
        for (let k = -3; k <= 3; k++) {
          points.push([x, y, (THICKNESS * k) / 3.5, gx / norm, gy / norm, 0, 0.9]);
        }
      }
    }
  }

  cache.set(key, points);
  return points;
}

/**
 * Rend l'icône dans une grille de `cols` x `rows` caractères (une case vide vaut ' ').
 * `angle` la tourne vers la gauche ou la droite, `tilt` vers le haut ou le bas,
 * en radians ; à zéro pour les deux, elle est exactement de face.
 */
export function renderIcon(name: string, cols: number, rows: number, angle: number, tilt = 0): string[] {
  const points = surface(name, Math.max(cols, rows * 2) + 12);
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const cb = Math.cos(tilt);
  const sb = Math.sin(tilt);
  const out = new Array<string>(cols * rows).fill(' ');
  const depth = new Array<number>(cols * rows).fill(-9);

  for (const [x, y, z, nx, ny, nz, weight] of points) {
    const x1 = x * ca + z * sa;
    const z1 = -x * sa + z * ca;
    const y2 = y * cb - z1 * sb;
    const z2 = y * sb + z1 * cb;
    const col = Math.floor((x1 * 1.04 + 0.5) * cols);
    const row = Math.floor((y2 * 1.04 + 0.5) * rows);
    if (col < 0 || row < 0 || col >= cols || row >= rows || z2 <= depth[row * cols + col]) {
      continue;
    }
    const n1x = nx * ca + nz * sa;
    const n1z = -nx * sa + nz * ca;
    const n2y = ny * cb - n1z * sb;
    const n2z = ny * sb + n1z * cb;
    const light = 0.3 + 0.7 * Math.max(0, n1x * 0.35 - n2y * 0.35 + n2z * 0.87);
    depth[row * cols + col] = z2;
    out[row * cols + col] = RAMP[Math.max(1, Math.round(light * weight * 7))];
  }
  return out;
}
