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
import { SkyEffect } from '../../core/services/sky.service';

interface Particle {
  x: number;
  y: number;
  speed: number;
  char: string;
  phase: number;
  length: number;
}

/** Cadence de l'icône ; l'effet météo avance une image sur deux. */
const FRAME_MS = 35;
/** Angles atteints quand le pointeur est au bord de la fenêtre, en radians. */
const MAX_TURN = 1.0;
const MAX_TILT = 0.6;
const CHAR_WIDTH_EM = 0.6;
const LINE_HEIGHT = 1.15;

/**
 * Rectangle de caractères : au premier plan une icône qui suit le pointeur (de face
 * quand il est sur elle) et, derrière,
 * un léger effet météo (pluie, neige, brume, éclairs, étoiles).
 */
@Component({
  selector: 'app-ascii-stage',
  template: `
    <pre #sky class="layer sky" aria-hidden="true"></pre>
    <pre #front class="layer front" aria-hidden="true"></pre>
  `,
  styles: [
    `
      :host {
        position: relative;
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
    `
  ]
})
export class AsciiStageComponent implements AfterViewInit, OnDestroy {
  readonly icon = input('default');
  readonly effect = input<SkyEffect>('none');

  @ViewChild('sky') private skyRef!: ElementRef<HTMLPreElement>;
  @ViewChild('front') private frontRef!: ElementRef<HTMLPreElement>;

  private cols = 0;
  private rows = 0;
  private particles: Particle[] = [];
  private particlesFor = '';
  private frame = 0;
  private ticks = 0;
  /** Orientation visée (d'après le pointeur) et orientation affichée, qui la rattrape en douceur. */
  private aim = { turn: 0, tilt: 0 };
  private pose = { turn: 0, tilt: 0 };
  private pointerSeen = false;
  private readonly onPointer = (event: PointerEvent) => {
    const box = this.host.nativeElement.getBoundingClientRect();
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
    private zone: NgZone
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
    this.cols = Math.max(0, Math.floor(el.clientWidth / (fontSize * CHAR_WIDTH_EM)));
    this.rows = Math.max(0, Math.floor(el.clientHeight / (fontSize * LINE_HEIGHT)));
    this.particlesFor = '';
  }

  /** `advance` : fait aussi avancer l'effet météo d'une image. */
  private draw(advance = false): void {
    const { cols, rows } = this;
    if (!this.frontRef || cols < 8 || rows < 4) {
      return;
    }
    const still = !!this.motion?.matches;

    // Icône : un carré à l'écran, soit deux fois plus de colonnes que de lignes.
    const iconRows = Math.round(Math.min(rows, Math.floor(cols / 2)) * 0.82);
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
    const left = Math.floor((cols - iconCols) / 2);
    const top = Math.floor((rows - iconRows) / 2);

    const front = new Array<string>(cols * rows).fill(' ');
    for (let r = 0; r < iconRows; r++) {
      for (let c = 0; c < iconCols; c++) {
        front[(top + r) * cols + left + c] = icon[r * iconCols + c];
      }
    }

    const sky = this.drawSky(front, still, advance && !still);
    this.frontRef.nativeElement.textContent = this.join(front);
    this.skyRef.nativeElement.textContent = this.join(sky);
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
    const effect = this.effect();
    const sky = new Array<string>(cols * rows).fill(' ');
    if (effect === 'none') {
      return sky;
    }

    const key = `${effect}:${cols}x${rows}`;
    if (this.particlesFor !== key) {
      this.particles = this.seed(effect);
      this.particlesFor = key;
    }

    // Jamais derrière l'icône : l'effet reste dans les cases vides.
    const put = (x: number, y: number, char: string) => {
      const c = Math.floor(x);
      const r = Math.floor(y);
      if (c >= 0 && r >= 0 && c < cols && r < rows && front[r * cols + c] === ' ') {
        sky[r * cols + c] = char;
      }
    };

    for (const p of this.particles) {
      if (moving) {
        this.move(p, effect);
      }
      if (effect === 'fog') {
        for (let i = 0; i < p.length; i++) {
          put(p.x + i, p.y, p.char);
        }
      } else if (effect === 'stars') {
        put(p.x, p.y, (this.frame + p.phase) % 40 < 3 ? '+' : p.char);
      } else {
        put(p.x, p.y, p.char);
      }
    }

    if (effect === 'storm' && !still) {
      this.drawBolt(put);
    }
    return sky;
  }

  private seed(effect: SkyEffect): Particle[] {
    const { cols, rows } = this;
    const area = cols * rows;
    const pick = (chars: string[]) => chars[Math.floor(Math.random() * chars.length)];
    const make = (count: number, build: () => Partial<Particle>): Particle[] =>
      Array.from({ length: Math.round(count) }, () => ({
        x: Math.random() * cols,
        y: Math.random() * rows,
        speed: 1,
        char: '·',
        phase: Math.floor(Math.random() * 40),
        length: 1,
        ...build()
      }));

    switch (effect) {
      case 'rain':
        return make(area * 0.03, () => ({ speed: 0.8 + Math.random() * 0.7, char: pick(['/', '/', "'"]) }));
      case 'storm':
        return make(area * 0.05, () => ({ speed: 1 + Math.random() * 0.8, char: pick(['/', '/', "'"]) }));
      case 'drizzle':
        return make(area * 0.016, () => ({ speed: 0.3 + Math.random() * 0.3, char: pick([':', '·', "'"]) }));
      case 'snow':
        return make(area * 0.02, () => ({ speed: 0.1 + Math.random() * 0.18, char: pick(['*', '·', '·', '+']) }));
      case 'fog':
        return make(rows * 0.9, () => ({
          speed: 0.04 + Math.random() * 0.1,
          char: pick(['~', '-', '-']),
          length: 6 + Math.floor(Math.random() * 12)
        }));
      case 'stars':
        return make(area * 0.008, () => ({ char: pick(['·', '·', '.']) }));
      default:
        return [];
    }
  }

  private move(p: Particle, effect: SkyEffect): void {
    const { cols, rows } = this;
    switch (effect) {
      case 'rain':
      case 'storm':
        p.y += p.speed;
        p.x -= p.speed * 0.45;
        break;
      case 'drizzle':
        p.y += p.speed;
        break;
      case 'snow':
        p.y += p.speed;
        p.x += Math.sin((this.frame + p.phase) / 9) * 0.12;
        break;
      case 'fog':
        p.x += p.speed;
        break;
      default:
        return;
    }
    if (p.y >= rows) {
      p.y -= rows;
      p.x = Math.random() * (cols + rows * 0.45);
    }
    if (p.x < -p.length) {
      p.x += cols + p.length;
    }
    if (p.x >= cols + (effect === 'fog' ? 0 : rows * 0.45)) {
      p.x = -p.length;
    }
  }

  /** Un éclair en zigzag, visible quelques images, toutes les 5 à 12 secondes. */
  private drawBolt(put: (x: number, y: number, char: string) => void): void {
    if (!this.bolt && this.frame >= this.nextBolt) {
      const cells: [number, number, string][] = [];
      let x = Math.floor(this.cols * (0.12 + Math.random() * 0.76));
      for (let y = 0; y < this.rows * (0.5 + Math.random() * 0.4); y++) {
        const step = Math.floor(Math.random() * 3) - 1;
        cells.push([x, y, step < 0 ? '/' : step > 0 ? '\\' : '|']);
        x += step;
      }
      this.bolt = { cells, until: this.frame + 4 };
      this.nextBolt = this.frame + 70 + Math.floor(Math.random() * 100);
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
