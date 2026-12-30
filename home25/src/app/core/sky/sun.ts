import { Sky } from '../services/sky.service';

/** Où le soleil peut passer : la largeur du rectangle ASCII, son haut, et la ligne d'horizon. En pixels. */
export interface SunFrame {
  left: number;
  right: number;
  top: number;
  horizon: number;
}

/** Un astre à dessiner : centre et rayon en pixels, opacité de 0 (absent) à 1. */
export interface Disc {
  x: number;
  y: number;
  radius: number;
  opacity: number;
}

export interface SunView {
  sun: Disc;
  /** Opacité des halos, qui s'éteignent quand le soleil passe sous l'horizon. */
  halo: number;
  color: string;
  moon: Disc;
  /** Force des bandes de couleur à l'horizon, au lever et au coucher. */
  glow: number;
  horizon: number;
}

const HIGH = [255, 209, 102];
const LOW = [255, 122, 85];

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};

/**
 * Le soleil suit le rectangle ASCII : il se lève à son coin gauche, passe au-dessus de l'icône et
 * se couche à son coin droit, derrière la ligne du bas de page. La lune refait le chemin la nuit.
 */
export function sunView(sky: Sky, frame: SunFrame): SunView {
  const width = frame.right - frame.left;
  const radius = Math.max(30, Math.min(62, width * 0.065));
  const place = (progress: number, size: number) => ({
    x: frame.left + size + (width - 2 * size) * clamp(progress),
    y: frame.horizon - Math.sin(Math.PI * clamp(progress)) * (frame.horizon - frame.top - size * 0.6),
    radius: size
  });

  // Les nuages le cachent là où ils passent ; un ciel couvert ou la pluie l'effacent en plus.
  const veil = sky.effect === 'fog' ? 0.45 : 1 - 0.72 * smooth((sky.cover - 0.5) / 0.5);
  const seen = veil * (1 - 0.85 * smooth(sky.intensity * 2));

  const sun = place(sky.sun.day, radius);
  sun.y += sky.sun.below * radius * 1.1;
  const low = 1 - smooth(Math.sin(Math.PI * clamp(sky.sun.day)) / 0.55);
  const color = HIGH.map((c, i) => Math.round(c + (LOW[i] - c) * low));

  return {
    sun: { ...sun, opacity: sky.sun.below < 1 ? seen : 0 },
    halo: smooth(sky.daylight / 0.6),
    color: `rgb(${color.join(' ')})`,
    moon: { ...place(sky.sun.night, radius * 0.7), opacity: seen * smooth(1 - sky.daylight / 0.12) },
    glow: sky.sun.glow,
    horizon: frame.horizon
  };
}
