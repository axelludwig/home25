import { Injectable } from '@angular/core';

/** Effet joué dans le rectangle ASCII, en plus des nuages et des étoiles. */
export type SkyEffect = 'none' | 'rain' | 'drizzle' | 'storm' | 'snow' | 'fog';

export interface Sky {
  /** Famille de temps (clear, rain, snow...), utile pour le débogage. */
  key: string;
  /** Couleur de fond en aplat. */
  color: string;
  effect: SkyEffect;
  /** Part du ciel couverte par les nuages, de 0 à 1 (`clouds.all`). */
  cover: number;
  /** Vitesse du vent, en m/s (`wind.speed`). */
  wind: number;
  /** Sens du vent à l'écran : 1 pousse vers la droite (vent d'ouest), -1 vers la gauche. */
  drift: 1 | -1;
  /** Force des précipitations, de 0 (aucune) à 1 (10 mm/h et plus). */
  intensity: number;
  /** Part de jour : 0 la nuit, 1 en journée. */
  daylight: number;
  /** La nuit, par temps sec : les étoiles se voient dans les trouées. */
  stars: boolean;
  /** Course du soleil et de la lune. */
  sun: {
    /** Avancée de la journée : 0 au lever, 1 au coucher. */
    day: number;
    /** Avancée de la nuit : 0 au coucher, 1 au lever. */
    night: number;
    /** Passage sous l'horizon : 0 tant que le soleil est levé, 1 une demi-heure avant ou après. */
    below: number;
    /** Embrasement du lever et du coucher, de 0 à 1. */
    glow: number;
  };
}

interface WeatherLike {
  weather?: { id: number; icon?: string }[];
  sys?: { sunrise?: number; sunset?: number };
  clouds?: { all?: number };
  wind?: { speed?: number; deg?: number };
  rain?: { '1h'?: number };
  snow?: { '1h'?: number };
}

/** Un ciel forcé : `null` laisse la valeur de la météo réelle. */
interface SkyPreview {
  /** Famille de temps (`?sky=rain`). */
  family: string | null;
  /** Couverture, de 0 à 1 (`?cover=65`). */
  cover: number | null;
  /** Vent, en m/s. */
  wind: number | null;
  /** Précipitations, en mm/h. */
  rate: number | null;
  /** Heure de la journée, en secondes depuis minuit. */
  clock: number | null;
  /** Pleine nuit (`?sky=rain-night`). */
  night: boolean;
  /** Décalage en heures, pour voir défiler la journée. */
  hours: number;
}

const NO_PREVIEW: SkyPreview = { family: null, cover: null, wind: null, rate: null, clock: null, night: false, hours: 0 };

/** Lever et coucher du soleil, en secondes depuis minuit. */
export interface SunClock {
  sunrise: number;
  sunset: number;
}

interface Family {
  /** Teinte en plein jour, soleil au plus haut. */
  noon: string;
  /** Teinte en pleine nuit. */
  night: string;
  /** Part de teinte chaude au lever et au coucher : forte par ciel dégagé, nulle sous l'orage. */
  warm: number;
  effect: SkyEffect;
  /** Couverture (0 à 1) et précipitations (mm/h) supposées quand la météo ne les donne pas, ou en test. */
  cover: number;
  rate: number;
}

// Toutes les teintes restent assez sombres pour garder le texte clair lisible.
const FAMILIES: Record<string, Family> = {
  clear: { noon: '#2b7fb3', night: '#1f3550', warm: 1, effect: 'none', cover: 0, rate: 0 },
  clouds: { noon: '#5c88a2', night: '#263a4c', warm: 0.7, effect: 'none', cover: 0.4, rate: 0 },
  overcast: { noon: '#687f8c', night: '#2a3a48', warm: 0.25, effect: 'none', cover: 1, rate: 0 },
  drizzle: { noon: '#5a7686', night: '#26343f', warm: 0.15, effect: 'drizzle', cover: 0.85, rate: 0.8 },
  rain: { noon: '#4a6475', night: '#24323d', warm: 0.1, effect: 'rain', cover: 0.85, rate: 3 },
  storm: { noon: '#3b4553', night: '#20262f', warm: 0, effect: 'storm', cover: 0.95, rate: 8 },
  snow: { noon: '#71899a', night: '#33424f', warm: 0.15, effect: 'snow', cover: 0.9, rate: 2 },
  fog: { noon: '#6c7d85', night: '#333d44', warm: 0.2, effect: 'fog', cover: 0.6, rate: 0 }
};

const TWILIGHT = '#c0575a';
const PREVIEW_ORDER = ['rain', 'snow', 'storm', 'fog', 'drizzle', 'clear', 'overcast'];
const PREVIEW_COVERS = [0, 0.25, 0.5, 0.75, 1];
/** Précipitations qui valent une force de 1, en mm/h. */
const FULL_RATE = 10;
const MINUTE = 60;
const HOUR = 3600;

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};

/** Mélange deux couleurs hexadécimales ; `t` = 0 donne `a`, 1 donne `b`. */
function mix(a: string, b: string, t: number): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return (
    '#' +
    [0, 1, 2]
      .map((i) =>
        Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * clamp(t))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  );
}

/** Teintes à mi-chemin entre deux familles ; `t` = 0 donne `a`, 1 donne `b`. */
function blend(a: Family, b: Family, t: number): Pick<Family, 'noon' | 'night' | 'warm'> {
  return {
    noon: mix(a.noon, b.noon, t),
    night: mix(a.night, b.night, t),
    warm: a.warm + (b.warm - a.warm) * clamp(t)
  };
}

/**
 * Précipitations en mm/h d'après le code OpenWeather, quand la mesure sur une heure manque :
 * le dernier chiffre du code suit la force (500 faible, 501 modérée, 502 forte...).
 */
function rateOf(id: number | undefined, fallback: number): number {
  if (id === undefined) {
    return fallback;
  }
  const step = id % 10;
  if (id >= 300 && id < 400) return step === 0 ? 0.3 : step === 1 ? 0.8 : 1.5;
  if (id >= 200 && id < 700) return step === 0 ? 1 : step === 1 ? 4 : 10;
  return fallback;
}

@Injectable({ providedIn: 'root' })
export class SkyService {
  /** Ce qui est forcé, par l'adresse, les touches de test ou le mode démo. */
  private preview: SkyPreview = NO_PREVIEW;
  private previewIndex = -1;
  private coverIndex = -1;

  /** Fin de l'éclair en cours, sur l'horloge de `performance.now()` : le fond s'éclaire jusque-là. */
  flashUntil = 0;

  constructor() {
    this.readUrl();
  }

  /** Vrai quand le ciel est forcé pour un test : il ne doit pas être mémorisé. */
  get previewing(): boolean {
    const { family, cover, wind, rate, clock, night, hours } = this.preview;
    return night || hours !== 0 || [family, cover, wind, rate, clock].some((value) => value !== null);
  }

  /** Décalage d'heure de test en cours, en heures. */
  get offsetHours(): number {
    return this.preview.hours;
  }

  /** Couverture de test en cours, en pourcentage ; `null` = météo réelle. */
  get coverPercent(): number | null {
    return this.preview.cover === null ? null : Math.round(this.preview.cover * 100);
  }

  /** Force un ciel, à la place de tout ce qui l'était déjà (mode démo). */
  setPreview(preview: Partial<SkyPreview>): void {
    this.preview = { ...NO_PREVIEW, ...preview };
  }

  /** Revient à la météo réelle. */
  clearPreview(): void {
    this.preview = NO_PREVIEW;
    this.previewIndex = -1;
    this.coverIndex = -1;
  }

  /** Couverture et précipitations types d'une famille de temps. */
  typical(family: string): { cover: number; rate: number } {
    const { cover, rate } = FAMILIES[family];
    return { cover, rate };
  }

  /** Lever et coucher du soleil du jour, à l'heure locale. */
  sunClock(weather: WeatherLike | null | undefined): SunClock {
    const clock = (seconds: number | undefined, fallback: number) => {
      if (seconds === undefined) {
        return fallback * HOUR;
      }
      const date = new Date(seconds * 1000);
      return date.getHours() * HOUR + date.getMinutes() * MINUTE + date.getSeconds();
    };
    return { sunrise: clock(weather?.sys?.sunrise, 7), sunset: clock(weather?.sys?.sunset, 19) };
  }

  /** Passe au temps de test suivant (pluie, neige, orage...), puis revient à la météo réelle. */
  cyclePreview(): void {
    this.previewIndex = this.previewIndex + 1 > PREVIEW_ORDER.length - 1 ? -1 : this.previewIndex + 1;
    this.preview = { ...this.preview, family: this.previewIndex < 0 ? null : PREVIEW_ORDER[this.previewIndex] };
  }

  /** Passe à la couverture de test suivante (0, 25, 50, 75, 100 %), puis revient à la météo réelle. */
  cycleCover(): void {
    this.coverIndex = this.coverIndex + 1 > PREVIEW_COVERS.length - 1 ? -1 : this.coverIndex + 1;
    this.preview = { ...this.preview, cover: this.coverIndex < 0 ? null : PREVIEW_COVERS[this.coverIndex] };
  }

  /** Avance l'heure de test d'une heure ; revient à l'heure réelle après un tour complet. */
  advanceHour(): void {
    this.preview = { ...this.preview, hours: (this.preview.hours + 1) % 24 };
  }

  /** Un éclair vient de partir : le fond de page s'éclaire un court instant. */
  flash(milliseconds = 190): void {
    this.flashUntil = performance.now() + milliseconds;
  }

  /**
   * Traduit la météo et l'heure en ciel : couleur, nuages, vent, précipitations. La couleur
   * glisse en continu au fil de la journée (nuit, aube, midi, crépuscule) et avec la
   * couverture nuageuse (du bleu dégagé au gris couvert).
   * Renvoie `null` tant que la météo n'est pas chargée.
   */
  read(weather: WeatherLike | null | undefined, nowSeconds = Date.now() / 1000): Sky | null {
    const forced = this.preview;
    const id = weather?.weather?.[0]?.id;
    const key = forced.family ?? this.familyOf(id);
    if (!key) {
      return null;
    }
    const family = FAMILIES[key];
    // En test, la famille forcée apporte sa couverture et ses précipitations types.
    const real = forced.family === null ? weather : null;

    const measured = real?.clouds?.all;
    const cover = clamp(forced.cover ?? (measured === undefined ? family.cover : measured / 100));
    const wet = family.effect !== 'none' && family.effect !== 'fog';
    const rate = forced.rate ?? real?.rain?.['1h'] ?? real?.snow?.['1h'] ?? rateOf(real ? id : undefined, family.rate);
    const intensity = wet ? clamp(Math.sqrt(rate / FULL_RATE)) : 0;

    // Sans heures de lever et de coucher, on suppose 7 h et 19 h, heure locale.
    const midnight = new Date(nowSeconds * 1000).setHours(0, 0, 0, 0) / 1000;
    const sunrise = weather?.sys?.sunrise ?? midnight + 7 * HOUR;
    const sunset = weather?.sys?.sunset ?? midnight + 19 * HOUR;
    let now = (forced.clock === null ? nowSeconds : midnight + forced.clock) + forced.hours * HOUR;
    if (forced.night) {
      now = sunrise - 3 * HOUR;
    }
    // Ramène l'heure dans la journée dont on connaît le lever et le coucher.
    const day = 24 * HOUR;
    now = sunrise + ((((now - sunrise) % day) + day) % day);
    if (now > sunset + 6 * HOUR) {
      now -= day;
    }

    // Teintes : par temps sec, entre le ciel dégagé et le ciel couvert selon la couverture ;
    // sous la pluie ou la neige, d'autant plus proches de celles de la famille que ça tombe fort.
    const dry = blend(FAMILIES['clear'], FAMILIES['overcast'], smooth(cover));
    const tones = key === 'fog' ? family : wet ? blend({ ...family, ...dry }, family, 0.5 + 0.5 * intensity) : dry;

    // Part de jour : 0 la nuit, 1 en journée, en fondu autour du lever et du coucher.
    const daylight = Math.min(
      smooth((now - (sunrise - 30 * MINUTE)) / (75 * MINUTE)),
      smooth((sunset + 30 * MINUTE - now) / (75 * MINUTE))
    );
    // Hauteur du soleil : 0 à l'horizon, 1 à midi. La teinte s'éclaircit vers midi.
    const height = now > sunrise && now < sunset ? Math.sin((Math.PI * (now - sunrise)) / (sunset - sunrise)) : 0;
    const lowSun = mix(tones.noon, tones.night, 0.28);
    const dayColor = mix(lowSun, tones.noon, Math.pow(height, 0.7));
    const base = mix(tones.night, dayColor, daylight);

    // Teinte chaude, au plus fort pile au lever et au coucher.
    const bump = (moment: number) => clamp(1 - Math.abs(now - moment) / (70 * MINUTE));
    const glow = Math.max(bump(sunrise), bump(sunset)) * tones.warm;
    const sinceSunset = now > sunset ? now - sunset : now + day - sunset;

    // `wind.deg` donne d'où vient le vent : d'ouest (270°), il pousse les nuages vers la droite.
    const degrees = real?.wind?.deg;
    const drift = degrees !== undefined && Math.sin((degrees * Math.PI) / 180) > 1e-9 ? -1 : 1;

    return {
      key,
      color: mix(base, TWILIGHT, glow * 0.85),
      effect: family.effect,
      cover,
      wind: Math.max(0, forced.wind ?? real?.wind?.speed ?? 4),
      drift,
      intensity,
      daylight,
      stars: daylight < 0.15 && family.effect === 'none' && cover < 1,
      sun: {
        day: clamp((now - sunrise) / (sunset - sunrise)),
        night: clamp(sinceSunset / (day - (sunset - sunrise))),
        below: clamp(Math.max(sunrise - now, now - sunset) / (30 * MINUTE)),
        glow
      }
    };
  }

  /** Codes OpenWeather : 2xx orage, 3xx bruine, 5xx pluie, 6xx neige, 7xx brume, 800 dégagé, 80x nuages. */
  private familyOf(id: number | undefined): string | null {
    if (id === undefined) return null;
    if (id >= 200 && id < 300) return 'storm';
    if (id >= 300 && id < 400) return 'drizzle';
    if (id >= 500 && id < 600) return 'rain';
    if (id >= 600 && id < 700) return 'snow';
    if (id >= 700 && id < 800) return 'fog';
    if (id === 800) return 'clear';
    if (id <= 802) return 'clouds';
    return 'overcast';
  }

  /** `?sky=rain`, `?sky=snow-night`, `?cover=65`... forcent un ciel dès l'adresse, pour prévisualiser. */
  private readUrl(): void {
    try {
      const params = new URLSearchParams(globalThis.location?.search ?? '');
      const percent = params.get('cover');
      if (percent !== null && percent !== '' && Number.isFinite(Number(percent))) {
        this.preview = { ...this.preview, cover: clamp(Number(percent) / 100) };
      }
      const name = params.get('sky');
      if (!name) {
        return;
      }
      const family = name.replace(/-night$/, '');
      if (FAMILIES[family]) {
        this.preview = { ...this.preview, family, night: name.endsWith('-night') };
      }
    } catch {
      /* pas d'adresse côté serveur */
    }
  }
}
