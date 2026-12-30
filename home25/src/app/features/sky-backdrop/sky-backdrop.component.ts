import { isPlatformBrowser } from '@angular/common';
import { AfterViewInit, Component, ElementRef, Inject, NgZone, OnDestroy, PLATFORM_ID, ViewChild, input } from '@angular/core';
import { clouds, thresholds } from '../../core/sky/cloud-field';
import { Sky, SkyService } from '../../core/services/sky.service';

/** Cadence du dessin. Les nuages avancent lentement : inutile d'aller plus vite. */
const FRAME_MS = 1000 / 30;
/** Largeur et hauteur d'une bosse de nuage, en pixels : les nuages sont étirés en largeur. */
const SPAN_X = 300;
const SPAN_Y = 190;
/** La seconde couche de bruit est plus fine et glisse plus vite : les formes évoluent en avançant. */
const FINE = 1.9;
const FINE_SPEED = 1.55;
/** Nombre de cases de calcul visé : au-delà, les cases grossissent plutôt que de charger la machine. */
const MAX_CELLS = 60000;
/** Opacité du ton le plus léger des nuages, avant les réglages de jour et de pluie. */
const PRESENCE = 0.09;
const DRY_TINT = [255, 255, 255];
const WET_TINT = [10, 26, 36];
/** Brouillard : un gris clair, pas un blanc, pour que le texte reste lisible par-dessus. */
const FOG_TINT = [206, 217, 222];
/** Opacité du brouillard dans ses bancs les plus épais, en bas de l'écran et en plein jour. */
const FOG_DENSITY = 0.42;

/**
 * Fond de page de l'écran « flat » : une nappe de nuages en aplat, en trois tons, qui dérive
 * avec le vent. La surface couverte égale la couverture nuageuse : rien à 0 %, tout à 100 %.
 * Par brouillard, un voile continu la remplace, plus épais vers le bas.
 */
@Component({
  selector: 'app-sky-backdrop',
  template: `<canvas #canvas aria-hidden="true"></canvas>`,
  styles: [
    `
      :host {
        position: fixed;
        inset: 0;
        z-index: 0;
        pointer-events: none;
        opacity: 0;
        transition: opacity 1.6s ease;
      }
      :host(.on) {
        opacity: 1;
      }
      canvas {
        display: block;
        width: 100%;
        height: 100%;
      }
      @media (prefers-reduced-motion: reduce) {
        :host {
          transition: none;
        }
      }
    `
  ]
})
export class SkyBackdropComponent implements AfterViewInit, OnDestroy {
  readonly sky = input<Sky | null>(null);

  @ViewChild('canvas') private canvasRef!: ElementRef<HTMLCanvasElement>;

  private context: CanvasRenderingContext2D | null = null;
  /** Taille de la grille de calcul, et côté d'une case en pixels. */
  private width = 0;
  private height = 0;
  private cell = 4;
  private image: ImageData | null = null;
  private values = new Float32Array(0);
  /**
   * Les deux couches de bruit, calculées une fois par taille d'écran sur une bande plus large
   * que l'écran et qui boucle : à chaque image il ne reste qu'à les décaler et les additionner.
   */
  private coarse = new Float32Array(0);
  private fine = new Float32Array(0);
  private band = 0;
  /** Taille de l'écran à la dernière mesure, et moment de cette mesure. */
  private screen = '';
  private measuredAt = 0;
  /** Chemin parcouru par les nuages, en pixels. */
  private travelled = 0;
  /** Couverture affichée : elle rejoint en douceur celle de la météo. */
  private shown = 0;
  /** Part de brouillard affichée, de 0 à 1 : il se lève et se dissipe en douceur lui aussi. */
  private fog = 0;
  private lastDraw = 0;
  private lastState = '';
  private frame = 0;
  private resize: ResizeObserver | null = null;
  private motion: MediaQueryList | null = null;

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
    this.context = this.canvasRef.nativeElement.getContext('2d');
    if (!this.context) {
      return;
    }
    this.motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.resize = new ResizeObserver(() => this.measure());
    this.resize.observe(this.host.nativeElement);
    this.measure();
    // Hors de la zone Angular : le dessin ne déclenche aucune détection de changements.
    this.zone.runOutsideAngular(() => {
      const loop = (time: number) => {
        this.frame = requestAnimationFrame(loop);
        this.tick(time);
      };
      this.frame = requestAnimationFrame(loop);
    });
  }

  ngOnDestroy(): void {
    this.resize?.disconnect();
    if (isPlatformBrowser(this.platformId)) {
      cancelAnimationFrame(this.frame);
    }
  }

  private measure(): void {
    const el = this.host.nativeElement;
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h || !this.context || this.screen === `${w}x${h}`) {
      return;
    }
    this.screen = `${w}x${h}`;
    this.measuredAt = performance.now();
    this.cell = Math.max(4, Math.min(12, Math.ceil(Math.sqrt((w * h) / MAX_CELLS))));
    this.width = Math.ceil(w / this.cell);
    this.height = Math.ceil(h / this.cell);
    const canvas = this.canvasRef.nativeElement;
    canvas.width = this.width;
    canvas.height = this.height;
    this.image = this.context.createImageData(this.width, this.height);
    this.values = new Float32Array(this.width * this.height);
    this.band = 0;
    this.lastState = '';
  }

  /** Calcule les deux couches de bruit sur une bande de trois écrans de large, qui boucle. */
  private buildBand(): void {
    const { width, height, cell } = this;
    // Nombre entier de bosses sur la bande : la boucle est sans couture.
    const coarsePeriod = Math.max(4, Math.ceil((3 * width * cell) / SPAN_X));
    const finePeriod = Math.round(coarsePeriod * FINE);
    const band = Math.round((coarsePeriod * SPAN_X) / cell);
    this.coarse = new Float32Array(band * height);
    this.fine = new Float32Array(band * height);
    for (let y = 0; y < height; y++) {
      const v = (y * cell) / SPAN_Y;
      for (let x = 0; x < band; x++) {
        this.coarse[y * band + x] = clouds((x * coarsePeriod) / band, v, coarsePeriod);
        this.fine[y * band + x] = clouds((x * finePeriod) / band, v * FINE + 12.3, finePeriod);
      }
    }
    this.band = band;
  }

  private tick(time: number): void {
    const elapsed = time - this.lastDraw;
    // Pendant qu'on redimensionne la fenêtre, on attend qu'elle se pose avant de recalculer le bruit.
    const settling = !this.band && time - this.measuredAt < 200;
    if (document.hidden || elapsed < FRAME_MS || !this.image || settling) {
      return;
    }
    this.lastDraw = time;
    const seconds = Math.min(0.1, elapsed / 1000);
    const sky = this.sky();
    const still = !!this.motion?.matches;
    // Le brouillard remplace la nappe de nuages.
    const foggy = sky?.effect === 'fog';
    const target = sky && !foggy ? sky.cover : 0;
    const fogTarget = foggy ? 1 : 0;
    const flash = !still && time < this.skyService.flashUntil;

    if (still) {
      // Animations réduites : nuages immobiles, redessinés seulement si le ciel change.
      this.shown = target;
      this.fog = fogTarget;
      const state = `${target}:${fogTarget}:${sky?.intensity}:${sky?.daylight.toFixed(2)}:${this.width}x${this.height}`;
      if (state === this.lastState) {
        return;
      }
      this.lastState = state;
    } else {
      if (sky) {
        this.travelled += sky.drift * (6 + sky.wind * 5) * seconds;
      }
      // La couverture rejoint sa cible en une à deux secondes : les nuages se forment, ils n'apparaissent pas d'un coup.
      this.shown += (target - this.shown) * (1 - Math.exp(-seconds / 0.7));
      if (Math.abs(target - this.shown) < 0.002) {
        this.shown = target;
      }
      this.fog += (fogTarget - this.fog) * (1 - Math.exp(-seconds / 0.9));
      if (Math.abs(fogTarget - this.fog) < 0.002) {
        this.fog = fogTarget;
      }
      const state = this.shown <= 0 && this.fog <= 0 ? 'vide' : '';
      if (state && state === this.lastState) {
        return;
      }
      this.lastState = state;
    }

    this.draw(sky, flash);
    this.host.nativeElement.classList.add('on');
  }

  private draw(sky: Sky | null, flash: boolean): void {
    const { context, image, width, height, cell, values } = this;
    if (!context || !image) {
      return;
    }
    const count = width * height;
    const data = image.data;
    if (!sky || (this.shown <= 0 && this.fog <= 0)) {
      context.clearRect(0, 0, width, height);
      return;
    }
    if (!this.band) {
      this.buildBand();
    }
    const { band, coarse, fine } = this;

    // Décalage des deux couches, en cases : partie entière, et reste pour un glissement continu.
    const wrap = (cells: number) => ((cells % band) + band) % band;
    const coarseShift = wrap(-this.travelled / cell);
    const fineShift = wrap((-this.travelled * FINE_SPEED) / cell);
    const c0 = Math.floor(coarseShift);
    const cf = coarseShift - c0;
    const f0 = Math.floor(fineShift);
    const ff = fineShift - f0;
    for (let y = 0, j = 0; y < height; y++) {
      const row = y * band;
      let ci = c0;
      let fi = f0;
      for (let x = 0; x < width; x++) {
        const cn = ci + 1 === band ? 0 : ci + 1;
        const fn = fi + 1 === band ? 0 : fi + 1;
        values[j++] =
          0.62 * (coarse[row + ci] + (coarse[row + cn] - coarse[row + ci]) * cf) +
          0.38 * (fine[row + fi] + (fine[row + fn] - fine[row + fi]) * ff);
        ci = cn;
        fi = fn;
      }
    }

    // Trois tons : toute la nappe, sa moitié la plus dense, son cœur. Le premier seuil est
    // celui qui couvre exactement la part de ciel demandée.
    const [whole, dense, core] = thresholds(values, count, [this.shown, this.shown * 0.5, this.shown * 0.2]);

    // Par temps sec les nuages éclaircissent le ciel ; sous la pluie ou la neige ils l'assombrissent.
    const wet = sky.intensity > 0;
    const tint = wet && !flash ? WET_TINT : DRY_TINT;
    const a1 = PRESENCE * (wet ? 1.4 * (0.6 + 0.4 * sky.intensity) : 0.5 + 0.5 * sky.daylight);
    const a2 = a1 * 1.6;
    const a3 = a1 * 2.2;
    const edge = 0.02;
    const cloudy = this.shown > 0;
    const thick = this.fog * FOG_DENSITY * (0.55 + 0.45 * sky.daylight);
    for (let j = 0, i = 0; j < count; j++) {
      const v = values[j];
      let a = 0;
      if (cloudy && v > whole) {
        a = a1 * Math.min(1, (v - whole) / edge);
        if (v > dense) a += (a2 - a1) * Math.min(1, (v - dense) / edge);
        if (v > core) a += (a3 - a2) * Math.min(1, (v - core) / edge);
        if (flash) a = 0.14 + a * 1.5;
      }
      if (thick <= 0) {
        data[i++] = tint[0];
        data[i++] = tint[1];
        data[i++] = tint[2];
        data[i++] = Math.round(a * 255);
        continue;
      }
      // Le voile passe devant ce qui reste de nuages. Ses bancs suivent le même bruit, sans contour.
      const bank = Math.max(0, Math.min(1, (v - 0.3) / 0.4));
      const f = thick * (0.35 + 0.65 * bank * bank * (3 - 2 * bank)) * (0.45 + (0.55 * j) / count);
      const total = f + a * (1 - f);
      const share = total > 0 ? f / total : 0;
      data[i++] = tint[0] + (FOG_TINT[0] - tint[0]) * share;
      data[i++] = tint[1] + (FOG_TINT[1] - tint[1]) * share;
      data[i++] = tint[2] + (FOG_TINT[2] - tint[2]) * share;
      data[i++] = Math.round(total * 255);
    }
    context.putImageData(image, 0, 0);
  }
}
