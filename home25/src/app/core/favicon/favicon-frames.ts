/**
 * Icône de l'onglet : un nuage en pixels sur une grille de 16 cases, éveillé le jour, endormi la nuit.
 *
 * Ce fichier ne dépend ni d'Angular ni du navigateur : il décrit les images (`frame`), sait les
 * écrire en SVG (`frameSvg`) et tire au hasard la suite d'images à jouer (`daySequence`,
 * `nightSequence`). `tools/favicon-static.mjs` s'en sert aussi pour fabriquer les icônes fixes.
 */

export type Cell = readonly [number, number];

export interface FrameLayer {
  cells: Cell[];
  color: string;
  opacity: number;
}

export interface Frame {
  background: string;
  /** Calques dessinés dans l'ordre : le nuage d'abord, puis ce qui est peint par-dessus. */
  layers: FrameLayer[];
}

export const GRID = 16;
/** Rayon des coins de la tuile, en cases. */
export const CORNER = 3.2;

const DAY = '#687f8c';
const NIGHT = '#2a3a48';
const INK = '#f4fafd';
const PINK = '#ff9fb2';
const GOLD = '#eda100';
const YELLOW = '#ffd166';
const BLUE = '#6fc3f0';
const RED = '#ef6f6c';

// Le nuage : trois bosses arrondies et un creux d'une case entre elles. Aucun creux ne descend
// jusqu'à la ligne des yeux : il reste toujours une case de nuage au-dessus d'un œil, sinon l'œil
// s'ouvre sur le ciel.
const CLOUD_LEFT = 1;
const CLOUD_TOP = 3;
const CLOUD = [
  '......###.....',
  '.....#####....',
  '..##.#####.##.',
  '..###########.',
  '.#############',
  '.#############',
  '##############',
  '##############',
  '##############',
  '.############.'
];

/** Cases d'un petit dessin (lignes de `#` et de `.`) dont (x, y) est le coin haut gauche. */
function pattern(rows: string[], x: number, y: number): Cell[] {
  const cells: Cell[] = [];
  rows.forEach((row, r) =>
    [...row].forEach((char, k) => {
      if (char === '#') {
        cells.push([x + k, y + r]);
      }
    })
  );
  return cells;
}

const HEART = ['#.#', '###', '.#.'];
const STAR = ['.#.', '###', '.#.'];
const BIG_Z = ['###', '..#', '#..', '###'];
const NOTE = ['.##', '.#.', '##.'];
const SMALL_Z = ['##.', '.#.', '.##'];

// Le visage est centré sur la colonne 7 ; une ligne vide sépare les yeux de la bouche.
const EYES: Cell[] = [[5, 7], [5, 8], [9, 7], [9, 8]];
const HAPPY_EYES: Cell[] = [[4, 8], [5, 7], [6, 8], [8, 8], [9, 7], [10, 8]];
const SHUT_EYES: Cell[] = [[4, 8], [5, 8], [6, 8], [8, 8], [9, 8], [10, 8]];
const SQUEEZED_EYES: Cell[] = [[4, 7], [5, 8], [4, 9], [10, 7], [9, 8], [10, 9]];
const SMILE: Cell[] = [[6, 10], [7, 11], [8, 10]];
const FLAT_MOUTH: Cell[] = [[6, 11], [7, 11], [8, 11]];
const ROUND_MOUTH: Cell[] = [[7, 10], [7, 11]];
const ASLEEP: Cell[] = [...SHUT_EYES, [7, 10]];
const bothEyes = (shape: string[]): Cell[] => [...pattern(shape, 4, 7), ...pattern(shape, 8, 7)];

type Paint = [cells: Cell[], color: string, opacity?: number];

interface Face {
  /** Cases découpées dans le nuage. */
  holes: Cell[];
  /** Cases de couleur posées sur le nuage : elles bougent avec lui. */
  paint?: Paint[];
  /** Ce qui flotte autour du nuage, sans bouger avec lui. */
  around?: Paint[];
}

const FACES: Record<string, Face> = {
  open: { holes: [...EYES, ...SMILE] },
  blink: { holes: [[5, 8], [9, 8], ...SMILE] },
  happy: { holes: [...HAPPY_EYES, ...SMILE] },
  wink: { holes: [[5, 7], [5, 8], [8, 8], [9, 8], [10, 8], ...SMILE] },
  surprised: { holes: [[4, 7], [5, 7], [4, 8], [5, 8], [9, 7], [10, 7], [9, 8], [10, 8], ...ROUND_MOUTH] },
  grumpy: { holes: [...SQUEEZED_EYES, [6, 11], [7, 10], [8, 11]] },
  left: { holes: [[4, 7], [4, 8], [8, 7], [8, 8], ...SMILE] },
  right: { holes: [[6, 7], [6, 8], [10, 7], [10, 8], ...SMILE] },
  tongue: { holes: [...EYES, [6, 10], [7, 10], [8, 10]], paint: [[[[8, 11]], PINK]] },
  laugh: { holes: [...HAPPY_EYES, [6, 10], [7, 10], [8, 10], [7, 11]] },
  hearts: { holes: FLAT_MOUTH, paint: [[bothEyes(HEART), PINK]] },
  dazzled: { holes: [[7, 11]], paint: [[bothEyes(STAR), GOLD]] },
  shades: { holes: [...pattern(['###.###', '###.###'], 4, 7), [7, 7], ...SMILE] },
  kiss1: { holes: [[5, 8], [9, 8], [7, 10]], around: [[pattern(HEART, 11, 1), PINK, 1]] },
  kiss2: { holes: [[5, 8], [9, 8], [7, 10]], around: [[pattern(HEART, 12, 1), PINK, 0.6]] },
  sing1: { holes: [...HAPPY_EYES, ...ROUND_MOUTH], around: [[pattern(NOTE, 11, 1), INK, 1]] },
  sing2: { holes: [...HAPPY_EYES, [7, 10]], around: [[pattern(NOTE, 12, 1), INK, 1]] },
  asleep: { holes: ASLEEP },
  snoring: { holes: [...SHUT_EYES, ...ROUND_MOUTH] },
  peeking: { holes: [[5, 7], [5, 8], [8, 8], [9, 8], [10, 8], [7, 10]] },
  yawning: { holes: [...SQUEEZED_EYES, ...pattern(['###', '###'], 6, 10)] },
  nightmare: { holes: [...SQUEEZED_EYES, [6, 11], [7, 10], [8, 11]] },
  bubble1: { holes: ASLEEP, paint: [[[[8, 10]], BLUE]] },
  bubble2: { holes: ASLEEP, paint: [[pattern(['##', '##'], 8, 10), BLUE]] },
  bubble3: { holes: ASLEEP, paint: [[pattern(['###', '#.#', '###'], 8, 10), BLUE]] },
  bubblePop: { holes: ASLEEP, paint: [[pattern(['#.#', '...', '#.#'], 8, 10), BLUE, 0.55]] },
  nightcap: { holes: ASLEEP, paint: [[pattern(['...##', '.###.', '###..'], 7, 0), RED], [[[12, 1]], INK]] }
};

/** Une image : le nuage décalé de `dy` cases, son visage, puis ce qui flotte autour. */
function build(background: string, faceName: string, dy = 0, around: Paint[] = []): Frame {
  const face = FACES[faceName];
  const holes = new Set(face.holes.map(([x, y]) => `${x},${y + dy}`));
  const cloud: Cell[] = [];
  CLOUD.forEach((row, r) =>
    [...row].forEach((char, k) => {
      const x = CLOUD_LEFT + k;
      const y = CLOUD_TOP + r + dy;
      if (char === '#' && !holes.has(`${x},${y}`)) {
        cloud.push([x, y]);
      }
    })
  );
  const layer = ([cells, color, opacity = 1]: Paint, shift: number): FrameLayer => ({
    cells: cells.map(([x, y]): Cell => [x, y + shift]),
    color,
    opacity
  });
  return {
    background,
    layers: [
      { cells: cloud, color: INK, opacity: 1 },
      ...(face.paint ?? []).map((paint) => layer(paint, dy)),
      ...[...(face.around ?? []), ...around].map((paint) => layer(paint, 0))
    ]
  };
}

// La nuit, le nuage respire : une case plus bas quand il expire (dy 2), et les deux étoiles
// brillent à tour de rôle au même rythme.
const stars = (breathingOut: boolean): Paint[] => [
  [[[2, 2]], INK, breathingOut ? 0.4 : 0.95],
  [[[5, 1]], INK, breathingOut ? 0.95 : 0.4]
];
const night = (faceName: string, dy: number, around: Paint[] = [], sky = true): Frame =>
  build(NIGHT, faceName, dy, [...(sky ? stars(dy > 1) : []), ...around]);

function buildFrames(): Record<string, Frame> {
  const frames: Record<string, Frame> = {};

  for (const name of Object.keys(FACES).slice(0, Object.keys(FACES).indexOf('asleep'))) {
    frames[name] = build(DAY, name);
  }

  // Dodo et rêve : 8 pas. Quelque chose apparaît au-dessus du nuage, glisse et s'efface
  // (un « z », ou un cœur quand il rêve).
  const floating: Record<string, (Paint | null)[]> = {
    sleep: [null, [pattern(BIG_Z, 11, 1), INK, 0.55], [pattern(BIG_Z, 11, 1), INK, 1], [pattern(BIG_Z, 12, 1), INK, 0.45]],
    dream: [null, [pattern(HEART, 11, 2), PINK, 0.6], [pattern(HEART, 11, 1), PINK, 1], [pattern(HEART, 12, 1), PINK, 0.5]]
  };
  for (const [name, steps] of Object.entries(floating)) {
    for (let step = 0; step < 8; step++) {
      const thing = steps[step % 4];
      if (name === 'dream' && !thing) {
        continue; // sans rien qui flotte : mêmes images que « sleep »
      }
      frames[`${name}${step}`] = night('asleep', step < 4 ? 1 : 2, thing ? [thing] : []);
    }
  }

  // Il ronfle : bouche ouverte, et « z », « zz », « zzz » s'écrivent en arc au-dessus de lui.
  const zzz = (count: number): Cell[] =>
    ([[2, 2], [7, 0], [11, 1]] as Cell[]).slice(0, count).flatMap(([x, y]) => pattern(SMALL_Z, x, y));
  ([[1, 1, 1], [2, 1, 1], [3, 1, 1], [3, 2, 1], [3, 2, 0.45]] as const).forEach(([count, dy, opacity], k) => {
    frames[`snore${k + 1}`] = night('snoring', dy, [[zzz(count), INK, opacity]], false);
  });

  // Une bulle gonfle au coin de la bouche, puis éclate.
  for (const name of ['bubble1', 'bubble2', 'bubble3', 'bubblePop']) {
    frames[name] = night(name, 1);
  }

  // Une étoile filante traverse le ciel de droite à gauche, une image par quart de seconde.
  const shooting: [Cell, Cell[]][] = [
    [[12, 1], [[13, 1]]],
    [[9, 2], [[10, 2], [11, 1], [12, 1]]],
    [[6, 3], [[7, 2], [8, 2], [9, 2]]],
    [[3, 4], [[4, 4], [5, 3], [6, 3]]]
  ];
  shooting.forEach(([head, trail], k) => {
    frames[`shooting${k + 1}`] = night('asleep', 1, [
      [[head], YELLOW, 1],
      ...trail.map((cell, i): Paint => [[cell], INK, [0.6, 0.35, 0.2][i]])
    ]);
  });

  // Il ouvre un œil ; il bâille en s'étirant (une case plus haut) ; il dort avec son bonnet.
  frames['peek'] = night('peeking', 1);
  frames['yawn1'] = night('snoring', 1);
  frames['yawn2'] = night('yawning', 0);
  frames['cap1'] = night('nightcap', 1);
  frames['cap2'] = night('nightcap', 2);

  // Cauchemar : il se crispe, sursaute, et un éclair lui échappe.
  frames['nightmare1'] = night('nightmare', 1);
  frames['nightmare2'] = night('nightmare', 0, [[[[8, 13], [7, 14], [8, 14], [7, 15]], YELLOW, 1]]);

  // Il pleut en dormant : des gouttes tombent sous lui (il flotte une case plus haut pour leur
  // laisser la place).
  const rain: [number, Cell[]][] = [
    [0, [[4, 13], [8, 14], [11, 13], [6, 15]]],
    [0, [[4, 14], [8, 15], [11, 14], [6, 13]]],
    [1, [[4, 15], [9, 14], [11, 15], [6, 14]]],
    [1, [[4, 14], [9, 15], [11, 14], [6, 15]]]
  ];
  rain.forEach(([dy, drops], k) => {
    frames[`rain${k + 1}`] = night('asleep', dy, [[drops, BLUE, 1]]);
  });

  return frames;
}

let built: Record<string, Frame> | null = null;

/** Toutes les images, par nom. */
export function allFrames(): Record<string, Frame> {
  built ??= buildFrames();
  return built;
}

export function frame(name: string): Frame {
  return allFrames()[name] ?? allFrames()['open'];
}

/** L'image en SVG : une tuile aux coins arrondis et un carré par case. */
export function frameSvg(name: string): string {
  const { background, layers } = frame(name);
  const square = ([x, y]: Cell) => `M${x} ${y}h1v1h-1z`;
  const paths = layers
    .map(
      ({ cells, color, opacity }) =>
        `<path d="${cells.map(square).join('')}" fill="${color}"${opacity < 1 ? ` opacity="${opacity}"` : ''}/>`
    )
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID} ${GRID}">` +
    `<rect width="${GRID}" height="${GRID}" rx="${CORNER}" fill="${background}"/>${paths}</svg>`
  );
}

// ---------------------------------------------------------------------------------------------
// Suites d'images. Un pas dure un quart de seconde.

/** Durée d'un pas, en millisecondes. */
export const STEP_MS = 250;
/** Image de repos, quand les animations sont coupées. */
export const RESTING = { day: 'open', night: 'sleep0' } as const;

const times = (name: string, count: number): string[] => new Array<string>(count).fill(name);
const twice = (names: string[]): string[] => names.flatMap((name) => [name, name]);

/** Les têtes du jour. */
export const DAY_HEADS: Record<string, string[]> = {
  happy: times('happy', 6),
  wink: times('wink', 4),
  surprised: times('surprised', 5),
  grumpy: times('grumpy', 6),
  glance: [...times('left', 4), ...times('right', 4)],
  tongue: times('tongue', 6),
  laugh: times('laugh', 6),
  hearts: times('hearts', 7),
  dazzled: times('dazzled', 6),
  shades: times('shades', 8),
  kiss: [...times('kiss1', 3), ...times('kiss2', 3)],
  sing: twice(['sing1', 'sing2', 'sing1', 'sing2', 'sing1', 'sing2'])
};

/**
 * Les nuits. Chacune dure quatre secondes (huit pour le bonnet) : il inspire, puis il expire une
 * case plus bas.
 */
export const NIGHT_CYCLES: Record<string, string[]> = {
  sleep: twice(['sleep0', 'sleep1', 'sleep2', 'sleep3', 'sleep4', 'sleep5', 'sleep6', 'sleep7']),
  snore: twice(['snore1', 'snore2', 'snore3', 'snore4', 'snore4', 'snore5', 'sleep4', 'sleep4']),
  dream: twice(['sleep0', 'dream1', 'dream2', 'dream3', 'sleep4', 'dream5', 'dream6', 'dream7']),
  bubble: twice(['sleep0', 'bubble1', 'bubble2', 'bubble3', 'bubble3', 'bubblePop', 'sleep4', 'sleep4']),
  shootingStar: [...times('sleep0', 3), 'shooting1', 'shooting2', 'shooting3', 'shooting4', 'sleep0', ...times('sleep4', 8)],
  peek: twice(['sleep0', 'peek', 'peek', 'peek', 'sleep4', 'sleep4', 'sleep4', 'sleep4']),
  yawn: [...times('sleep0', 2), ...times('yawn1', 2), ...times('yawn2', 6), ...times('yawn1', 2), ...times('sleep4', 4)],
  nightcap: [...times('cap1', 8), ...times('cap2', 8), ...times('cap1', 8), ...times('cap2', 8)],
  nightmare: [
    ...times('nightmare1', 2),
    ...times('nightmare2', 2),
    ...times('nightmare1', 2),
    ...times('nightmare2', 2),
    ...times('nightmare1', 2),
    ...times('sleep4', 6)
  ],
  rain: twice(['rain1', 'rain2', 'rain1', 'rain2', 'rain3', 'rain4', 'rain3', 'rain4'])
};

/** Part des nuits sans histoire : un simple dodo. */
const PLAIN_SLEEP = 0.5;

export interface Sequence {
  /** Tête ou nuit tirée, à repasser au tirage suivant pour ne pas l'avoir deux fois de suite. */
  pick: string;
  frames: string[];
}

const between = (min: number, max: number, random: () => number) => min + Math.floor(random() * (max - min + 1));
const oneOf = (names: string[], random: () => number) => names[Math.floor(random() * names.length)];

/** Le jour : il regarde, cligne des yeux deux fois, puis tire une tête au hasard (toutes les 7 à 15 s). */
export function daySequence(previous: string, random: () => number = Math.random): Sequence {
  const pick = oneOf(Object.keys(DAY_HEADS).filter((name) => name !== previous), random);
  return {
    pick,
    frames: [
      ...times('open', between(8, 20, random)),
      'blink',
      ...times('open', between(8, 20, random)),
      'blink',
      ...times('open', between(6, 16, random)),
      ...DAY_HEADS[pick]
    ]
  };
}

/** La nuit : un simple dodo une fois sur deux, sinon une autre nuit, jamais deux fois la même de suite. */
export function nightSequence(previous: string, random: () => number = Math.random): Sequence {
  if (random() < PLAIN_SLEEP) {
    return { pick: previous, frames: NIGHT_CYCLES['sleep'] };
  }
  const pick = oneOf(Object.keys(NIGHT_CYCLES).filter((name) => name !== 'sleep' && name !== previous), random);
  return { pick, frames: NIGHT_CYCLES[pick] };
}
