import { isPlatformBrowser } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  Inject,
  NgZone,
  OnDestroy,
  PLATFORM_ID,
  ViewChild,
  input
} from '@angular/core';
import { renderIcon } from '../../core/ascii/ascii-icons';
import { cloudField, thresholds } from '../../core/sky/cloud-field';
import { SunView } from '../../core/sky/sun';
import { Sky, SkyEffect, SkyService } from '../../core/services/sky.service';

interface Particle {
  x: number;
  y: number;
  /** Tirages propres à la particule, entre 0 et 1 : sa vitesse, et son caractère sous la pluie. */
  speed: number;
  weight: number;
  /** Choix du caractère dans la liste de l'effet. */
  pick: number;
  phase: number;
  length: number;
}

interface Star {
  x: number;
  y: number;
  phase: number;
  char: string;
}

/** Chute d'une précipitation : part des cases occupées, pente (colonnes par ligne), vitesse (lignes par image). */
interface Fall {
  density: number;
  slant: number;
  speed: (particle: Particle) => number;
}

/** Cadence de l'icône ; l'effet météo avance une image sur deux. */
const FRAME_MS = 35;
const SKY_STEP_SECONDS = (2 * FRAME_MS) / 1000;
/** Angles atteints quand le pointeur est au bord de la fenêtre, en radians. */
const MAX_TURN = 1.0;
const MAX_TILT = 0.6;
const CHAR_WIDTH_EM = 0.6;
const LINE_HEIGHT = 1.15;
/** Part du rectangle, en partant du haut, où les nuages sont pleins ; ils s'effilochent dessous. */
const CLOUD_BAND = 0.34;
/** Du bord au cœur du nuage. Les nuages de pluie sont plus chargés. */
const LIGHT_CLOUD = ['·', ':', '-', '='];
const HEAVY_CLOUD = ['·', ':', '-', '=', '%'];
/** Une goutte sans nuage au-dessus d'elle attend son tour, hors du rectangle. */
const WAITING = -99;

/**
 * Rectangle de caractères : au premier plan une icône qui suit le pointeur (de face
 * quand il est sur elle) et, derrière, le ciel du moment : des nuages qui dérivent avec
 * le vent, autant que le ciel est couvert, et ce qui en tombe (pluie, neige, éclairs),
 * ou la brume, ou les étoiles dans les trouées.
 */
@Component({
  selector: 'app-ascii-stage',
  template: `
    <pre #sky class="layer sky" aria-hidden="true"></pre>
    <pre #star class="layer star" aria-hidden="true"></pre>
    <pre #front class="layer front" aria-hidden="true"></pre>
  `,
  styles: [
    `
      :host {
        display: block;
        overflow: hidden;
        font-family: var(--ui-font-mono, ui-monospace, monospace);
        font-size: clamp(9px, 1.15vw, 15px);
        line-height: 1.15;
      }
      .layer {
        position: absolute;
        inset: 0;
        margin: 0;
        font: inherit;
        white-space: pre;
        overflow: hidden;
      }
      .sky {
        opacity: 0.55;
      }
      .star {
        font-weight: 500;
      }
    `
  ]
})
export class AsciiStageComponent implements AfterViewInit, OnDestroy {
  readonly icon = input('default');
  readonly sky = input<Sky | null>(null);
  /** Le soleil ou la lune en caractères ; `null` : aucun. */
  readonly sun = input<SunView | null>(null);
  /** Case où tient l'icône : le ciel, lui, remplit tout le composant. */
  readonly iconBox = input<HTMLElement | null>(null);
  /** Bloc de texte posé sur le ciel : ses lignes restent dégagées. */
  readonly textBox = input<HTMLElement | null>(null);

  @ViewChild('sky') private skyRef!: ElementRef<HTMLPreElement>;
  @ViewChild('star') private starRef!: ElementRef<HTMLPreElement>;
  @ViewChild('front') private frontRef!: ElementRef<HTMLPreElement>;

  private cols = 0;
  private rows = 0;
  /** Taille d'un caractère, en pixels. */
  private cellWidth = 8;
  private cellHeight = 15;
  private particles: Particle[] = [];
  private particlesFor = '';
  private stars: Star[] = [];
  private starsFor = '';
  /** Par case : 0 pour le ciel, sinon l'épaisseur du nuage. Par colonne : la ligne la plus basse du nuage. */
  private cloudAt = new Uint8Array(0);
  private cloudBase = new Int16Array(0);
  private cloudValues = new Float32Array(0);
  /** Chemin parcouru par les nuages, en colonnes. */
  private travelled = 0;
  private frame = 0;
  private ticks = 0;
  /** Orientation visée (d'après le pointeur) et orientation affichée, qui la rattrape en douceur. */
  private aim = { turn: 0, tilt: 0 };
  private pose = { turn: 0, tilt: 0 };
  private pointerSeen = false;
  private readonly onPointer = (event: PointerEvent) => {
    const box = (this.iconBox() ?? this.host.nativeElement).getBoundingClientRect();
    const clamp = (value: number) => Math.max(-1, Math.min(1, value));
    // Écart au centre de l'icône, rapporté à la demi-fenêtre : 0 au centre, 1 au bord.
    const dx = clamp((event.clientX - (box.left + box.width / 2)) / (window.innerWidth / 2));
    const dy = clamp((event.clientY - (box.top + box.height / 2)) / (window.innerHeight / 2));
    this.aim = { turn: dx * MAX_TURN, tilt: -dy * MAX_TILT };
    this.pointerSeen = true;
  };
  private bolt: { cells: [number, number, string][]; until: number } | null = null;
  private nextBolt = 40;
  private timer: ReturnType<typeof setInterval> | null = null;
  private resize: ResizeObserver | null = null;
  private motion: MediaQueryList | null = null;
  private readonly onMotionChange = () => this.start();

  constructor(
    @Inject(PLATFORM_ID) private platformId: object,
    private host: ElementRef<HTMLElement>,
    private zone: NgZone,
    private skyService: SkyService
  ) {}

  ngAfterViewInit(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    this.motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.motion.addEventListener('change', this.onMotionChange);
    this.zone.runOutsideAngular(() => window.addEventListener('pointermove', this.onPointer, { passive: true }));
    this.resize = new ResizeObserver(() => {
      this.measure();
      this.draw();
    });
    this.resize.observe(this.host.nativeElement);
    this.measure();
    this.start();
  }

  ngOnDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
    this.resize?.disconnect();
    if (isPlatformBrowser(this.platformId)) {
      window.removeEventListener('pointermove', this.onPointer);
    }
    this.motion?.removeEventListener('change', this.onMotionChange);
  }

  /** Anime hors de la zone Angular : on écrit le texte directement, sans détection de changements. */
  private start(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.draw();
    this.zone.runOutsideAngular(() => {
      // Animations réduites : icône fixe, on redessine seulement si l'icône ou le ciel change.
      const delay = this.motion?.matches ? 500 : FRAME_MS;
      this.timer = setInterval(() => {
        if (!document.hidden) {
          this.ticks++;
          const advance = this.ticks % 2 === 0;
          if (advance) {
            this.frame++;
          }
          this.draw(advance);
        }
      }, delay);
    });
  }

  private measure(): void {
    const el = this.host.nativeElement;
    const fontSize = parseFloat(getComputedStyle(el).fontSize) || 13;
    this.cellWidth = fontSize * CHAR_WIDTH_EM;
    this.cellHeight = fontSize * LINE_HEIGHT;
    this.cols = Math.max(0, Math.floor(el.clientWidth / this.cellWidth));
    this.rows = Math.max(0, Math.floor(el.clientHeight / this.cellHeight));
    this.cloudAt = new Uint8Array(this.cols * this.rows);
    this.cloudBase = new Int16Array(this.cols);
    this.cloudValues = new Float32Array(this.cols * this.rows);
    this.particlesFor = '';
    this.starsFor = '';
  }

  /** `advance` : fait aussi avancer le ciel d'une image. */
  private draw(advance = false): void {
    const { cols, rows } = this;
    if (!this.frontRef || cols < 8 || rows < 4) {
      return;
    }
    const still = !!this.motion?.matches;

    // Icône : un carré à l'écran, soit deux fois plus de colonnes que de lignes.
    const room = this.cellsOf(this.iconBox()) ?? { left: 0, top: 0, right: cols, bottom: rows };
    const roomCols = room.right - room.left;
    const roomRows = room.bottom - room.top;
    const iconRows = Math.max(1, Math.round(Math.min(roomRows, Math.floor(roomCols / 2)) * 0.82));
    const iconCols = Math.round(iconRows * (LINE_HEIGHT / CHAR_WIDTH_EM));
    if (still) {
      this.pose = { turn: 0, tilt: 0 };
    } else {
      // Sans pointeur (écran tactile), l'icône se balance doucement d'elle-même.
      const aim = this.pointerSeen ? this.aim : { turn: Math.sin(performance.now() / 1400) * 0.45, tilt: 0 };
      this.pose.turn += (aim.turn - this.pose.turn) * 0.18;
      this.pose.tilt += (aim.tilt - this.pose.tilt) * 0.18;
    }
    const icon = renderIcon(this.icon(), iconCols, iconRows, this.pose.turn, this.pose.tilt);
    const left = Math.floor(room.left + (roomCols - iconCols) / 2);
    const top = Math.floor(room.top + (roomRows - iconRows) / 2);

    const front = new Array<string>(cols * rows).fill(' ');
    for (let r = 0; r < iconRows; r++) {
      for (let c = 0; c < iconCols; c++) {
        if (top + r >= 0 && top + r < rows && left + c >= 0 && left + c < cols) {
          front[(top + r) * cols + left + c] = icon[r * iconCols + c];
        }
      }
    }

    const sky = this.drawSky(front, still, advance && !still);
    this.drawStar(front, sky);
    this.frontRef.nativeElement.textContent = this.join(front);
    this.skyRef.nativeElement.textContent = this.join(sky);
  }

  /** Place d'un élément de la page, en colonnes et en lignes du composant. */
  private cellsOf(el: Element | null): { left: number; top: number; right: number; bottom: number } | null {
    if (!el) {
      return null;
    }
    const host = this.host.nativeElement.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const wide = this.cellWidth;
    const high = this.cellHeight;
    return {
      left: (box.left - host.left) / wide,
      top: (box.top - host.top) / high,
      right: (box.right - host.left) / wide,
      bottom: (box.bottom - host.top) / high
    };
  }

  /** Efface les caractères derrière chaque ligne de texte, avec un peu d'air sur les côtés. */
  private clearText(layers: string[][]): void {
    for (const line of Array.from(this.textBox()?.children ?? [])) {
      const box = this.cellsOf(line)!;
      if (box.right <= box.left) {
        continue;
      }
      for (let r = Math.max(0, Math.floor(box.top - 0.2)); r < Math.min(this.rows, Math.ceil(box.bottom + 0.2)); r++) {
        for (let c = Math.max(0, Math.floor(box.left - 1.5)); c < Math.min(this.cols, Math.ceil(box.right + 1.5)); c++) {
          layers.forEach((cells) => (cells[r * this.cols + c] = ' '));
        }
      }
    }
  }

  /** Soleil ou lune, entre l'icône et les nuages : seuls les nuages épais passent devant. */
  private drawStar(front: string[], sky: string[]): void {
    const view = this.sun();
    const el = this.starRef.nativeElement;
    if (!view) {
      el.textContent = '';
      this.clearText([sky]);
      return;
    }
    const { cols, rows, cellWidth, cellHeight } = this;
    const night = view.moon.opacity > view.sun.opacity;
    const star = night ? view.moon : view.sun;
    // Presque effacé par le mauvais temps, il ne doit pas trouer les nuages.
    const bright = star.opacity > 0.5;
    const box = this.host.nativeElement.getBoundingClientRect();
    const radius = star.radius * 1.15;
    const cx = star.x - box.left;
    const cy = Math.max(star.y - box.top, radius);
    const cells = new Array<string>(cols * rows).fill(' ');
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (front[i] !== ' ' || (bright ? this.cloudAt[i] > 2 : sky[i] !== ' ')) {
          continue;
        }
        const dx = ((c + 0.5) * cellWidth - cx) / radius;
        const dy = ((r + 0.5) * cellHeight - cy) / radius;
        const char = this.starChar(dx, dy, i);
        if (char !== ' ') {
          cells[i] = char;
          sky[i] = ' ';
        }
      }
    }
    el.style.color = night ? '#e6edf2' : view.color;
    el.style.opacity = star.opacity.toFixed(2);
    this.clearText([sky, cells]);
    el.textContent = this.join(cells);
  }

  /** Une lueur : dense au centre, puis un grain de plus en plus rare, qui scintille doucement. */
  private starChar(dx: number, dy: number, i: number): string {
    const light = Math.exp(-(dx * dx + dy * dy) * 0.42);
    const grain = (Math.imul(i + 1, 2654435761) >>> 0) / 4294967296;
    const level = light + (grain - 0.5) * 0.3 + Math.sin(this.frame / 14 + grain * 6.28) * 0.04;
    const ramp = ' ··:;+*#@';
    return light < 0.03 ? ' ' : ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor(level * ramp.length)))];
  }

  private join(cells: string[]): string {
    let text = '';
    for (let r = 0; r < this.rows; r++) {
      text += cells.slice(r * this.cols, (r + 1) * this.cols).join('') + '\n';
    }
    return text;
  }

  private drawSky(front: string[], still: boolean, moving: boolean): string[] {
    const { cols, rows } = this;
    const size = cols * rows;
    const cells = new Array<string>(size).fill(' ');
    const sky = this.sky();
    if (!sky) {
      return cells;
    }

    // Jamais derrière l'icône : le ciel reste dans les cases vides.
    const put = (x: number, y: number, char: string) => {
      const c = Math.floor(x);
      const r = Math.floor(y);
      if (c >= 0 && r >= 0 && c < cols && r < rows && front[r * cols + c] === ' ') {
        cells[r * cols + c] = char;
      }
    };

    // Nuages : ils dérivent avec le vent. La brume a son propre effet, sans nuages.
    if (moving) {
      this.travelled += sky.drift * (0.4 + sky.wind * 0.28) * SKY_STEP_SECONDS;
    }
    const cloudy = sky.cover > 0 && sky.effect !== 'fog';
    if (cloudy) {
      this.sampleClouds(sky);
    } else {
      this.cloudAt.fill(0);
      this.cloudBase.fill(-1);
    }

    if (sky.stars) {
      this.drawStars(put);
    }

    if (cloudy) {
      const ramp = sky.intensity > 0 ? HEAVY_CLOUD : LIGHT_CLOUD;
      for (let i = 0; i < size; i++) {
        if (this.cloudAt[i] && front[i] === ' ') {
          cells[i] = ramp[this.cloudAt[i] - 1];
        }
      }
    }

    if (sky.effect === 'fog') {
      this.drawFog(put, moving);
    } else if (sky.effect !== 'none') {
      this.drawFall(sky, put, moving, cloudy);
    } else {
      this.particles = [];
      this.particlesFor = '';
    }

    if (sky.effect === 'storm' && !still) {
      this.drawBolt(put, cloudy);
    } else {
      this.bolt = null;
    }
    return cells;
  }

  /**
   * Remplit `cloudAt` et `cloudBase`. Le haut du rectangle est couvert à hauteur de la
   * couverture nuageuse : rien à 0 %, une couche pleine à 100 %.
   */
  private sampleClouds(sky: Sky): void {
    const { cols, rows, cloudAt, cloudBase, cloudValues } = this;
    cloudAt.fill(0);
    cloudBase.fill(-1);
    // Décalage par colonnes entières : les nuages glissent sans que leurs caractères scintillent.
    const near = Math.floor(this.travelled);
    const far = Math.floor(this.travelled * 1.5);
    const levels = (sky.intensity > 0 ? HEAVY_CLOUD : LIGHT_CLOUD).length;
    // Sous la bande pleine, il faut un nuage de plus en plus épais pour descendre encore.
    const sinkAt = (r: number) => (r / rows < CLOUD_BAND ? 0 : Math.pow((r / rows - CLOUD_BAND) / 0.22, 1.5) * 0.5);

    let bandRows = 0;
    for (let r = 0; r < rows && sinkAt(r) <= 1; r++) {
      if (sinkAt(r) === 0) {
        bandRows = r + 1;
      }
      for (let c = 0; c < cols; c++) {
        cloudValues[r * cols + c] = cloudField((c - near) / 24, (c - far) / 24, r / 5.2);
      }
    }
    const threshold = sky.cover >= 1 ? 0 : thresholds(cloudValues, bandRows * cols, [sky.cover])[0];
    for (let r = 0; r < rows; r++) {
      const sink = sinkAt(r);
      if (sink > 1) {
        break;
      }
      for (let c = 0; c < cols; c++) {
        const depth = cloudValues[r * cols + c] - sink - threshold;
        if (depth >= 0) {
          cloudAt[r * cols + c] = 1 + Math.min(levels - 1, Math.floor(depth / 0.035));
          cloudBase[c] = r;
        }
      }
    }
  }

  /** Étoiles fixes qui scintillent, cachées par les nuages qui passent. */
  private drawStars(put: (x: number, y: number, char: string) => void): void {
    const { cols, rows } = this;
    const key = `${cols}x${rows}`;
    if (this.starsFor !== key) {
      this.stars = Array.from({ length: Math.round(cols * rows * 0.008) }, () => ({
        x: Math.floor(Math.random() * cols),
        y: Math.floor(Math.random() * rows),
        phase: Math.floor(Math.random() * 40),
        char: Math.random() < 0.3 ? '.' : '·'
      }));
      this.starsFor = key;
    }
    for (const star of this.stars) {
      if (!this.cloudAt[star.y * cols + star.x]) {
        put(star.x, star.y, (this.frame + star.phase) % 40 < 3 ? '+' : star.char);
      }
    }
  }

  private newParticle(): Particle {
    return {
      x: Math.random() * this.cols,
      y: Math.random() * this.rows,
      speed: Math.random(),
      weight: Math.random(),
      pick: Math.floor(Math.random() * 12),
      phase: Math.floor(Math.random() * 40),
      length: 1
    };
  }

  /** Brouillard : de longs traits qui glissent lentement à l'horizontale. */
  private drawFog(put: (x: number, y: number, char: string) => void, moving: boolean): void {
    const { cols, rows } = this;
    const key = `fog:${cols}x${rows}`;
    if (this.particlesFor !== key) {
      this.particles = Array.from({ length: Math.round(rows * 2) }, () => ({
        ...this.newParticle(),
        length: 10 + Math.floor(Math.random() * 26)
      }));
      this.particlesFor = key;
    }
    const chars = ['~', '-', '-'];
    for (const p of this.particles) {
      if (moving) {
        p.x += 0.04 + p.speed * 0.1;
        if (p.x >= cols) {
          p.x = -p.length;
        }
      }
      for (let i = 0; i < p.length; i++) {
        put(p.x + i, p.y, chars[p.pick % chars.length]);
      }
    }
  }

  /** Comment tombe la précipitation du moment : plus il pleut, plus c'est dense et rapide ; le vent la couche. */
  private fallOf(sky: Sky): Fall {
    const k = sky.intensity;
    const lean = (perWind: number, most: number) => sky.drift * Math.min(most, perWind * sky.wind);
    switch (sky.effect) {
      case 'storm':
        return { density: 0.012 + 0.06 * k, slant: lean(0.06, 1.3), speed: (p) => (0.7 + k) * (0.8 + 0.4 * p.speed) };
      case 'drizzle':
        return { density: 0.006 + 0.016 * k, slant: lean(0.03, 0.6), speed: (p) => 0.3 + 0.3 * p.speed };
      case 'snow':
        return { density: 0.008 + 0.03 * k, slant: lean(0.11, 2.2), speed: (p) => (0.1 + 0.18 * p.speed) * (0.8 + 0.6 * k) };
      default:
        return { density: 0.006 + 0.05 * k, slant: lean(0.06, 1.3), speed: (p) => (0.55 + 0.95 * k) * (0.8 + 0.4 * p.speed) };
    }
  }

  private fallChar(effect: SkyEffect, p: Particle, slant: number, intensity: number): string {
    if (effect === 'drizzle') {
      return [':', '·', "'"][p.pick % 3];
    }
    if (effect === 'snow') {
      return ['*', '·', '·', '+'][p.pick % 4];
    }
    // Pluie fine : des apostrophes ; pluie forte : des traits, penchés par le vent.
    if (p.weight > 0.3 + 0.7 * intensity) {
      return "'";
    }
    return Math.abs(slant) < 0.18 ? '|' : slant < 0 ? '/' : '\\';
  }

  /** Pluie, bruine, neige : elles ne tombent que sous les nuages, donc une averse passe en rideaux. */
  private drawFall(
    sky: Sky,
    put: (x: number, y: number, char: string) => void,
    moving: boolean,
    underClouds: boolean
  ): void {
    const { cols, rows } = this;
    const fall = this.fallOf(sky);
    const key = `${sky.effect}:${cols}x${rows}`;
    if (this.particlesFor !== key) {
      this.particles = [];
      this.particlesFor = key;
    }

    // Le vent décale la chute : les gouttes partent d'assez loin pour remplir tout le rectangle.
    const shift = fall.slant * rows;
    const from = Math.min(0, -shift);
    const to = cols + Math.max(0, -shift);
    const drop = (p: Particle, anywhere: boolean) => {
      for (let tries = 0; tries < 8; tries++) {
        const x = from + Math.random() * (to - from);
        let top = 0;
        if (underClouds) {
          const base = this.cloudBase[Math.max(0, Math.min(cols - 1, Math.floor(x)))];
          if (base < 0) {
            continue;
          }
          top = base + 1;
        }
        p.x = x;
        p.y = anywhere ? top + Math.random() * Math.max(1, rows - top) : top;
        return;
      }
      p.y = WAITING;
    };

    const target = Math.round(cols * rows * fall.density);
    while (this.particles.length < target) {
      const p = this.newParticle();
      drop(p, true);
      this.particles.push(p);
    }
    this.particles.length = Math.min(this.particles.length, target);

    const reach = Math.abs(shift) + 2;
    for (const p of this.particles) {
      if (moving) {
        if (p.y === WAITING) {
          drop(p, false);
        } else {
          const speed = fall.speed(p);
          p.y += speed;
          p.x += speed * fall.slant;
          if (sky.effect === 'snow') {
            p.x += Math.sin((this.frame + p.phase) / 9) * 0.12;
          }
          if (p.y >= rows || p.x < -reach || p.x > cols + reach) {
            drop(p, false);
          }
        }
      }
      if (p.y !== WAITING) {
        put(p.x, p.y, this.fallChar(sky.effect, p, fall.slant, sky.intensity));
      }
    }
  }

  /**
   * Un éclair en zigzag, visible quelques images, toutes les 5 à 12 secondes. Il part
   * d'un nuage quand il y en a un, et éclaire le fond de page un instant.
   */
  private drawBolt(put: (x: number, y: number, char: string) => void, fromCloud: boolean): void {
    if (!this.bolt && this.frame >= this.nextBolt) {
      const { cols, rows } = this;
      let x = Math.floor(cols * (0.12 + Math.random() * 0.76));
      let start = 0;
      if (fromCloud) {
        for (let tries = 0; tries < 10 && this.cloudBase[x] < 0; tries++) {
          x = Math.floor(Math.random() * cols);
        }
        start = Math.max(0, this.cloudBase[x]);
      }
      const cells: [number, number, string][] = [];
      const end = start + (rows - start) * (0.55 + Math.random() * 0.4);
      for (let y = start; y < end; y++) {
        const step = Math.floor(Math.random() * 3) - 1;
        cells.push([x, y, step < 0 ? '/' : step > 0 ? '\\' : '|']);
        x += step;
      }
      this.bolt = { cells, until: this.frame + 4 };
      this.nextBolt = this.frame + 70 + Math.floor(Math.random() * 100);
      this.skyService.flash();
    }
    if (this.bolt) {
      if (this.frame > this.bolt.until) {
        this.bolt = null;
        return;
      }
      for (const [x, y, char] of this.bolt.cells) {
        put(x, y, char);
      }
    }
  }
}
