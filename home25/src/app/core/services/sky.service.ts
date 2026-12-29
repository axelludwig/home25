import { Injectable } from '@angular/core';

/** Effet joué dans le rectangle ASCII. */
export type SkyEffect = 'none' | 'rain' | 'drizzle' | 'storm' | 'snow' | 'fog' | 'stars';

export interface Sky {
  /** Famille de temps (clear, rain, snow...), utile pour le débogage. */
  key: string;
  /** Couleur de fond en aplat. */
  color: string;
  effect: SkyEffect;
}

interface WeatherLike {
  weather?: { id: number; icon?: string }[];
  sys?: { sunrise?: number; sunset?: number };
}

interface Family {
  /** Teinte en plein jour, soleil au plus haut. */
  noon: string;
  /** Teinte en pleine nuit. */
  night: string;
  /** Part de teinte chaude au lever et au coucher : forte par ciel dégagé, nulle sous l'orage. */
  warm: number;
  effect: SkyEffect;
}

// Toutes les teintes restent assez sombres pour garder le texte clair lisible.
const FAMILIES: Record<string, Family> = {
  clear: { noon: '#4d89ab', night: '#1f3550', warm: 1, effect: 'none' },
  clouds: { noon: '#5c88a2', night: '#263a4c', warm: 0.7, effect: 'none' },
  overcast: { noon: '#687f8c', night: '#2a3a48', warm: 0.25, effect: 'none' },
  drizzle: { noon: '#5a7686', night: '#26343f', warm: 0.15, effect: 'drizzle' },
  rain: { noon: '#4a6475', night: '#24323d', warm: 0.1, effect: 'rain' },
  storm: { noon: '#3b4553', night: '#20262f', warm: 0, effect: 'storm' },
  snow: { noon: '#71899a', night: '#33424f', warm: 0.15, effect: 'snow' },
  fog: { noon: '#6c7d85', night: '#333d44', warm: 0.2, effect: 'fog' }
};

const TWILIGHT = '#9a6a70';
const PREVIEW_ORDER = ['rain', 'snow', 'storm', 'fog', 'drizzle', 'clear', 'overcast'];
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

@Injectable({ providedIn: 'root' })
export class SkyService {
  /** Famille forcée (`?sky=rain`, ou touche de test) ; `null` = météo réelle. */
  private forcedFamily: string | null = null;
  /** Heure forcée de nuit (`?sky=rain-night`). */
  private forcedNight = false;
  /** Décalage d'heure de test, pour voir défiler la journée. */
  private hourOffset = 0;
  private previewIndex = -1;

  constructor() {
    this.readUrl();
  }

  /** Vrai quand le ciel est forcé pour un test : il ne doit pas être mémorisé. */
  get previewing(): boolean {
    return this.forcedFamily !== null || this.forcedNight || this.hourOffset !== 0;
  }

  /** Décalage d'heure de test en cours, en heures. */
  get offsetHours(): number {
    return this.hourOffset;
  }

  /** Passe au temps de test suivant (pluie, neige, orage...), puis revient à la météo réelle. */
  cyclePreview(): void {
    this.previewIndex = this.previewIndex + 1 > PREVIEW_ORDER.length - 1 ? -1 : this.previewIndex + 1;
    this.forcedFamily = this.previewIndex < 0 ? null : PREVIEW_ORDER[this.previewIndex];
  }

  /** Avance l'heure de test d'une heure ; revient à l'heure réelle après un tour complet. */
  advanceHour(): void {
    this.hourOffset = (this.hourOffset + 1) % 24;
  }

  /**
   * Traduit la météo et l'heure en couleur de ciel et en effet. La couleur glisse
   * en continu au fil de la journée : nuit, aube, matin, midi, soir, crépuscule.
   * Renvoie `null` tant que la météo n'est pas chargée.
   */
  read(weather: WeatherLike | null | undefined, nowSeconds = Date.now() / 1000): Sky | null {
    const key = this.forcedFamily ?? this.familyOf(weather?.weather?.[0]?.id);
    if (!key) {
      return null;
    }
    const family = FAMILIES[key];

    // Sans heures de lever et de coucher, on suppose 7 h et 19 h, heure locale.
    const midnight = new Date(nowSeconds * 1000).setHours(0, 0, 0, 0) / 1000;
    const sunrise = weather?.sys?.sunrise ?? midnight + 7 * HOUR;
    const sunset = weather?.sys?.sunset ?? midnight + 19 * HOUR;
    let now = nowSeconds + this.hourOffset * HOUR;
    if (this.forcedNight) {
      now = sunrise - 3 * HOUR;
    }
    // Ramène l'heure dans la journée dont on connaît le lever et le coucher.
    const day = 24 * HOUR;
    now = sunrise + ((((now - sunrise) % day) + day) % day);
    if (now > sunset + 6 * HOUR) {
      now -= day;
    }

    // Part de jour : 0 la nuit, 1 en journée, en fondu autour du lever et du coucher.
    const daylight = Math.min(
      smooth((now - (sunrise - 30 * MINUTE)) / (75 * MINUTE)),
      smooth((sunset + 30 * MINUTE - now) / (75 * MINUTE))
    );
    // Hauteur du soleil : 0 à l'horizon, 1 à midi. La teinte s'éclaircit vers midi.
    const height = now > sunrise && now < sunset ? Math.sin((Math.PI * (now - sunrise)) / (sunset - sunrise)) : 0;
    const lowSun = mix(family.noon, family.night, 0.28);
    const dayColor = mix(lowSun, family.noon, Math.pow(height, 0.7));
    const base = mix(family.night, dayColor, daylight);

    // Teinte chaude, au plus fort pile au lever et au coucher.
    const bump = (moment: number) => clamp(1 - Math.abs(now - moment) / (45 * MINUTE));
    const glow = Math.max(bump(sunrise), bump(sunset)) * family.warm * 0.75;

    return {
      key,
      color: mix(base, TWILIGHT, glow),
      effect: key === 'clear' && daylight < 0.15 ? 'stars' : family.effect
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

  /** `?sky=rain`, `?sky=snow-night`... force un ciel dès l'adresse, pour prévisualiser. */
  private readUrl(): void {
    try {
      const name = new URLSearchParams(globalThis.location?.search ?? '').get('sky');
      if (!name) {
        return;
      }
      const family = name.replace(/-night$/, '');
      if (FAMILIES[family]) {
        this.forcedFamily = family;
        this.forcedNight = name.endsWith('-night');
      }
    } catch {
      /* pas d'adresse côté serveur */
    }
  }
}
