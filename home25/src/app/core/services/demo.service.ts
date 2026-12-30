import { Injectable, computed, inject, signal } from '@angular/core';
import { SkyService, SunClock } from './sky.service';

const MINUTE = 60;
const HOUR = 3600;
const DAY = 24 * HOUR;
/** Durée du passage d'une scène à l'autre, en secondes. */
const BLEND_SECONDS = 1.5;
/** Au-delà, l'onglet dormait : la visite reprend où elle en était. */
const MAX_STEP = 0.1;

/** Un moment de la journée : un repère du soleil (ou minuit) et un décalage en minutes. */
type Moment = readonly ['midnight' | 'sunrise' | 'noon' | 'sunset', number];

/** Une valeur fixe, ou qui va de la première à la seconde pendant la scène. */
type Range = number | readonly [number, number];

interface Scene {
  name: string;
  family: string;
  /** Durée, en secondes. */
  seconds: number;
  from: Moment;
  to: Moment;
  /** Couverture nuageuse, de 0 à 1. */
  cover: Range;
  /** Vent, en m/s. */
  wind: Range;
  /** Précipitations, en mm/h. */
  rate: Range;
}

/** Ce que la démo impose au ciel à un instant donné. */
export interface DemoState {
  family: string;
  /** Heure de la journée, en secondes depuis minuit. */
  clock: number;
  cover: number;
  wind: number;
  rate: number;
}

// Les heures suivent le soleil du jour : la visite est la même en décembre et en juin.
export const SCENES: readonly Scene[] = [
  { name: 'aube', family: 'clear', seconds: 8, from: ['sunrise', -45], to: ['sunrise', 45], cover: 0.1, wind: 3, rate: 0 },
  { name: 'le ciel se couvre', family: 'clouds', seconds: 9, from: ['noon', -60], to: ['noon', 30], cover: [0, 1], wind: 5, rate: 0 },
  { name: 'bruine', family: 'drizzle', seconds: 5, from: ['noon', 40], to: ['noon', 60], cover: 0.85, wind: 3, rate: 0.8 },
  { name: 'pluie', family: 'rain', seconds: 8, from: ['noon', 65], to: ['noon', 100], cover: 0.9, wind: [4, 12], rate: [1, 10] },
  { name: 'orage', family: 'storm', seconds: 9, from: ['noon', 105], to: ['noon', 130], cover: 0.95, wind: 12, rate: 9 },
  { name: 'crépuscule', family: 'clear', seconds: 10, from: ['sunset', -45], to: ['sunset', 45], cover: 0.15, wind: 3, rate: 0 },
  { name: 'nuit étoilée', family: 'clear', seconds: 9, from: ['midnight', -75], to: ['midnight', -45], cover: [0, 0.5], wind: 4, rate: 0 },
  { name: 'neige', family: 'snow', seconds: 8, from: ['midnight', 120], to: ['midnight', 150], cover: 0.9, wind: [1, 6], rate: [1, 5] },
  { name: 'brouillard', family: 'fog', seconds: 8, from: ['sunrise', 50], to: ['sunrise', 80], cover: 0.6, wind: 1, rate: 0 }
];

const wrapDay = (seconds: number) => ((seconds % DAY) + DAY) % DAY;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const at = (range: Range, t: number) => (typeof range === 'number' ? range : lerp(range[0], range[1], t));
/** Va d'une heure à l'autre par le chemin le plus court, en passant minuit s'il le faut. */
const lerpClock = (a: number, b: number, t: number) => wrapDay(a + (wrapDay(b - a + DAY / 2) - DAY / 2) * t);

/**
 * Mode démo (`?demo`, ou touche `D`) : une visite en boucle des temps et des heures du jour, et des
 * réglages à la main. Il ne fait que forcer le ciel de `SkyService` ; l'écran l'avance par `tick`.
 */
@Injectable({ providedIn: 'root' })
export class DemoService {
  private readonly sky = inject(SkyService);

  readonly open = signal(false);
  readonly playing = signal(false);
  readonly sceneIndex = signal(0);
  /** Vrai dès qu'un réglage est touché : l'écran ne montre plus une scène de la visite. */
  readonly manual = signal(false);
  readonly state = signal<DemoState>({ family: 'clear', clock: 0, cover: 0, wind: 0, rate: 0 });
  readonly sun = signal<SunClock>({ sunrise: 7 * HOUR, sunset: 19 * HOUR });

  readonly label = computed(() => (this.manual() ? 'réglage libre' : SCENES[this.sceneIndex()].name));
  /** L'heure de la démo, « 17:42 ». */
  readonly time = computed(() => {
    const minutes = Math.floor(this.state().clock / MINUTE);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  });
  /** Fait-il nuit dans la démo ? `null` quand elle est fermée. */
  readonly night = computed(() => {
    if (!this.open()) {
      return null;
    }
    const { clock } = this.state();
    const { sunrise, sunset } = this.sun();
    return wrapDay(clock - sunrise) >= wrapDay(sunset - sunrise);
  });

  /** Temps passé dans la scène, en secondes. */
  private elapsed = 0;
  /** État quitté au dernier changement de scène, et avancée du passage au suivant. */
  private blendFrom: DemoState | null = null;
  private blended = 0;

  /** `still` : animations réduites, la visite attend qu'on la lance. */
  start(sun: SunClock, still: boolean): void {
    this.sun.set(sun);
    this.open.set(true);
    this.playing.set(!still);
    this.showScene(0);
  }

  stop(): void {
    this.open.set(false);
    this.playing.set(false);
    this.sky.clearPreview();
  }

  togglePlay(): void {
    if (this.playing()) {
      this.playing.set(false);
      return;
    }
    // Après un réglage à la main, on rejoint la scène en douceur.
    if (this.manual()) {
      this.leaveCurrent();
      this.manual.set(false);
    }
    this.playing.set(true);
  }

  /** Scène suivante (1) ou précédente (-1). */
  step(direction: 1 | -1): void {
    if (this.playing()) {
      this.leaveCurrent();
    }
    this.showScene((this.sceneIndex() + direction + SCENES.length) % SCENES.length);
  }

  /** Un réglage à la main met la visite en pause. */
  adjust(change: Partial<DemoState>): void {
    this.playing.set(false);
    this.manual.set(true);
    this.apply({ ...this.state(), ...change });
  }

  /** Change de temps, avec sa couverture et ses précipitations types. */
  chooseFamily(family: string): void {
    this.adjust({ family, ...this.sky.typical(family) });
  }

  /** Avance la visite de `seconds`. */
  tick(seconds: number, sun: SunClock): void {
    if (!this.open()) {
      return;
    }
    const last = this.sun();
    const moved = last.sunrise !== sun.sunrise || last.sunset !== sun.sunset;
    if (moved) {
      this.sun.set(sun);
    }
    if (this.playing()) {
      const step = Math.min(MAX_STEP, Math.max(0, seconds));
      this.elapsed += step;
      this.blended += step;
      if (this.elapsed >= SCENES[this.sceneIndex()].seconds) {
        this.step(1);
        return;
      }
    } else if (!moved || this.manual()) {
      return;
    }
    this.apply(this.current());
  }

  private showScene(index: number): void {
    this.sceneIndex.set(index);
    this.manual.set(false);
    if (this.playing()) {
      this.elapsed = 0;
    } else {
      // En pause, on montre le milieu de la scène : son moment le plus parlant.
      this.elapsed = SCENES[index].seconds / 2;
      this.blendFrom = null;
    }
    this.apply(this.current());
  }

  private leaveCurrent(): void {
    this.blendFrom = this.state();
    this.blended = 0;
  }

  /** L'état de la scène en cours, mêlé à celui qu'on vient de quitter. */
  private current(): DemoState {
    const scene = SCENES[this.sceneIndex()];
    const t = Math.min(1, this.elapsed / scene.seconds);
    const target: DemoState = {
      family: scene.family,
      clock: wrapDay(lerp(this.clockOf(scene.from), this.clockOf(scene.to), t)),
      cover: at(scene.cover, t),
      wind: at(scene.wind, t),
      rate: at(scene.rate, t)
    };
    const from = this.blendFrom;
    if (!from || this.blended >= BLEND_SECONDS) {
      this.blendFrom = null;
      return target;
    }
    const x = this.blended / BLEND_SECONDS;
    const k = x * x * (3 - 2 * x);
    return {
      family: target.family,
      clock: lerpClock(from.clock, target.clock, k),
      cover: lerp(from.cover, target.cover, k),
      wind: lerp(from.wind, target.wind, k),
      rate: lerp(from.rate, target.rate, k)
    };
  }

  private clockOf([anchor, minutes]: Moment): number {
    const { sunrise, sunset } = this.sun();
    const base = { midnight: 0, sunrise, sunset, noon: sunrise + wrapDay(sunset - sunrise) / 2 }[anchor];
    return base + minutes * MINUTE;
  }

  private apply(state: DemoState): void {
    this.state.set(state);
    this.sky.setPreview(state);
  }
}
