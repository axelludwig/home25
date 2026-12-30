import { isPlatformBrowser } from '@angular/common';
import {
  Component,
  ElementRef,
  isDevMode,
  afterNextRender,
  effect,
  Injector,
  HostListener,
  Inject,
  OnDestroy,
  OnInit,
  PLATFORM_ID,
  ViewChild,
  computed,
  inject,
  signal
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { iconFor } from '../../core/ascii/ascii-icons';
import { DemoService } from '../../core/services/demo.service';
import { HubLink, HubService } from '../../core/services/hub.service';
import { Sky, SkyService } from '../../core/services/sky.service';
import { SunView, sunView } from '../../core/sky/sun';
import { AsciiStageComponent } from '../../features/ascii-stage/ascii-stage.component';
import { DemoBarComponent } from '../../features/demo-bar/demo-bar.component';
import { SkyBackdropComponent } from '../../features/sky-backdrop/sky-backdrop.component';
import { SkySunComponent } from '../../features/sky-sun/sky-sun.component';
import { StoreService } from '../../features/weather/services/store.service';

/** Cadence du ciel pendant la démo : la journée y défile, une fois par seconde ferait des à-coups. */
const DEMO_MS = 50;

/**
 * Écran « flat » : grands noms sur une bande à défilement latéral, icône ASCII
 * en volume, fond en aplat qui suit la couleur du ciel, sous une nappe de nuages.
 */
@Component({
  selector: 'app-flat-screen',
  imports: [AsciiStageComponent, DemoBarComponent, SkyBackdropComponent, SkySunComponent],
  templateUrl: './flat-screen.component.html',
  styleUrl: './flat-screen.component.scss'
})
export class FlatScreenComponent implements OnInit, OnDestroy {
  readonly hub = inject(HubService);
  readonly store = inject(StoreService);
  readonly demo = inject(DemoService);
  private readonly skyService = inject(SkyService);
  private readonly document = inject(DOCUMENT);

  // Les liens privés rejoignent la bande une fois déverrouillé.
  readonly links = computed<HubLink[]>(() =>
    this.hub.unlocked() ? [...this.hub.publicLinks(), ...this.hub.privateLinks()] : this.hub.publicLinks()
  );
  /**
   * La bande répète la liste plusieurs fois : le nom sélectionné reste dans la copie n° 1,
   * et il faut assez de copies à sa droite pour remplir l'écran, quelle que soit sa largeur.
   */
  private readonly copies = signal(5);
  readonly loop = computed(() => {
    const links = this.links();
    return Array.from({ length: this.copies() }, (_, copy) => copy).flatMap((copy) => links.map((link, i) => ({ link, i, copy, key: `${copy}:${link.label}` })));
  });
  /** Vrai une fois la police chargée et la bande calée : déclenche le fondu d'entrée. */
  readonly ready = signal(false);
  readonly selected = signal(0);
  readonly current = computed<HubLink | undefined>(() => {
    const links = this.links();
    return links[Math.min(this.selected(), links.length - 1)];
  });
  readonly icon = computed(() => {
    const link = this.current();
    return link ? iconFor(link.label, link.icon) : 'default';
  });
  /** Adresse sans le protocole, pour l'affichage. */
  readonly host = computed(() => (this.current()?.url ?? '').replace(/^https?:\/\//, '').replace(/\/$/, ''));
  readonly dev = isDevMode();

  /** Décalage d'heure de test, pour l'indication en bas d'écran. */
  get testHours(): number {
    return this.skyService.offsetHours;
  }
  /** Couverture nuageuse de test, en pourcentage, pour l'indication en bas d'écran. */
  get testCover(): number | null {
    return this.skyService.coverPercent;
  }
  readonly count = computed(() => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(Math.min(this.selected() + 1, this.links().length))} / ${pad(this.links().length)}`;
  });

  time = '';
  sky: Sky | null = null;
  sun: SunView | null = null;

  @ViewChild('stage') private stage?: ElementRef<HTMLElement>;
  @ViewChild('strip') private strip?: ElementRef<HTMLElement>;

  private tick: ReturnType<typeof setInterval> | null = null;
  private demoTimer: ReturnType<typeof setInterval> | null = null;
  private demoTick = 0;
  /** Couleur affichée pendant la démo (rouge, vert, bleu) : elle rejoint en douceur celle du ciel. */
  private demoColor: number[] | null = null;
  /** Couleur d'avant la démo, à remettre si la météo n'est toujours pas arrivée. */
  private colorBefore = '';
  private brandClicks = 0;
  private brandTimer: ReturnType<typeof setTimeout> | null = null;
  private wheelTimer: ReturnType<typeof setTimeout> | null = null;
  private wheelDirection = 1;
  /** Position de la bande pendant un glissement, en pixels fractionnaires. */
  private glidePosition = 0;
  private lastFrame = 0;
  private readonly injector = inject(Injector);
  private scrollTarget: number | null = null;
  private scrollFrame = 0;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(@Inject(PLATFORM_ID) private platformId: object) {
    // Quand la liste change (chargement, déverrouillage), on se recale sur la copie du milieu.
    effect(() => {
      this.loop();
      if (isPlatformBrowser(this.platformId)) {
        afterNextRender(
          () => {
            this.jumpTo(this.links().length + this.selected());
            this.fitCopies();
          },
          { injector: this.injector }
        );
      }
    });
  }

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    try {
      this.weatherWidth = Number(localStorage.getItem('hub_weather_ch')) || this.weatherWidth;
    } catch {
      /* stockage indisponible */
    }
    this.refresh();
    this.tick = setInterval(() => this.refresh(), 1000);
    if (new URLSearchParams(window.location.search).has('demo')) {
      this.openDemo();
    }
    // La police arrive après le premier rendu et change les largeurs : on se recale,
    // puis on révèle l'écran. Sans réponse de la police, on révèle quand même vite.
    const reveal = () => requestAnimationFrame(() => this.ready.set(true));
    const fallback = setTimeout(reveal, 700);
    this.document.fonts?.ready.then(() => {
      this.jumpTo(this.links().length + this.selected());
      clearTimeout(fallback);
      reveal();
    });
  }

  ngOnDestroy(): void {
    if (this.tick) {
      clearInterval(this.tick);
    }
    if (this.demoTimer) {
      clearInterval(this.demoTimer);
    }
    if (this.brandTimer) {
      clearTimeout(this.brandTimer);
    }
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
    }
    if (this.wheelTimer) {
      clearTimeout(this.wheelTimer);
    }
    if (isPlatformBrowser(this.platformId)) {
      cancelAnimationFrame(this.scrollFrame);
    }
  }

  /** Heure, puis couleur du ciel d'après la météo du moment. */
  private refresh(): void {
    if (this.demo.open()) {
      this.refreshDemo();
      return;
    }
    this.time = new Intl.DateTimeFormat('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(new Date());

    // La largeur du texte météo est mémorisée : au prochain chargement, la barre d'attente aura la même.
    const length = this.weatherText().length;
    if (length && length !== this.weatherWidth) {
      this.weatherWidth = length;
      try {
        localStorage.setItem('hub_weather_ch', String(length));
      } catch {
        /* stockage indisponible */
      }
    }

    const sky = this.skyService.read(this.store.weatherData);
    if (sky && sky.color !== this.sky?.color) {
      this.document.documentElement.style.setProperty('--ui-bg-base', sky.color);
      // Mémorisée pour être appliquée dès le chargement suivant (script en tête d'index.html).
      try {
        if (!this.skyService.previewing) {
          localStorage.setItem('hub_sky', sky.color);
        }
      } catch {
        /* stockage indisponible : la couleur sera recalculée */
      }
    }
    this.sky = sky ?? this.sky;
    this.placeSun();
  }

  /** Cale la course du soleil sur le rectangle ASCII ; l'horizon est la ligne du bas de page. */
  private placeSun(): void {
    const box = this.stage?.nativeElement.getBoundingClientRect();
    const footer = this.document.querySelector('.hints')?.getBoundingClientRect();
    this.sun =
      this.sky && box?.width && footer
        ? sunView(this.sky, { left: box.left, right: box.right, top: box.top, horizon: footer.top })
        : null;
  }

  // ---------- mode démo ----------

  openDemo(): void {
    const root = this.document.documentElement;
    this.colorBefore = root.style.getPropertyValue('--ui-bg-base');
    // Coupe le fondu lent du fond (styles.scss) : c'est `refreshDemo` qui lisse la couleur.
    root.toggleAttribute('data-demo', true);
    this.demoColor = null;
    this.demoTick = performance.now();
    this.demo.start(this.skyService.sunClock(this.store.weatherData), this.reducedMotion());
    this.demoTimer = setInterval(() => this.refresh(), DEMO_MS);
    this.refresh();
  }

  closeDemo(): void {
    if (this.demoTimer) {
      clearInterval(this.demoTimer);
      this.demoTimer = null;
    }
    this.demo.stop();
    const root = this.document.documentElement;
    root.toggleAttribute('data-demo', false);
    root.style.setProperty('--ui-bg-base', this.colorBefore);
    // Sans `?demo` dans l'adresse, un rechargement ne relance pas la démo.
    const url = new URL(window.location.href);
    if (url.searchParams.has('demo')) {
      url.searchParams.delete('demo');
      window.history.replaceState(window.history.state, '', url);
    }
    this.sky = null;
    this.refresh();
  }

  /** Avance la démo ; rien de ce qu'elle montre n'est mémorisé. */
  private refreshDemo(): void {
    const now = performance.now();
    const seconds = (now - this.demoTick) / 1000;
    this.demoTick = now;
    this.demo.tick(seconds, this.skyService.sunClock(this.store.weatherData));
    this.time = this.demo.time();
    this.sky = this.skyService.read(this.store.weatherData);
    this.placeSun();
    if (!this.sky) {
      return;
    }
    const target = [1, 3, 5].map((i) => parseInt(this.sky!.color.slice(i, i + 2), 16));
    const shown = this.demoColor;
    const ease = 1 - Math.exp(-seconds / 0.35);
    this.demoColor = shown && !this.reducedMotion() ? shown.map((c, i) => c + (target[i] - c) * ease) : target;
    this.document.documentElement.style.setProperty(
      '--ui-bg-base',
      `rgb(${this.demoColor.map((c) => c.toFixed(1)).join(' ')})`
    );
  }

  private reducedMotion(): boolean {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /** Largeur réservée à la météo, en caractères : celle du texte de la dernière visite. */
  weatherWidth = 29;

  /** Ligne météo, par exemple « paris 10°C · overcast clouds » ; vide tant qu'elle charge. */
  weatherText(): string {
    if (this.demo.open()) {
      return `démo · ${this.demo.label()}`;
    }
    const weather = this.store.weatherData;
    if (!weather?.weather?.[0]) {
      return '';
    }
    const temp = weather.main?.temp;
    const degrees = temp === undefined ? '' : ` ${Math.round(temp)}°C`;
    return `${String(weather.name ?? '').toLowerCase()}${degrees} · ${weather.weather[0].description}`;
  }

  // ---------- bande à défilement latéral infini ----------

  /** Décalage de chaque nom de la bande (les trois copies), une fois calé à gauche. */
  private offsets(): number[] {
    const el = this.strip?.nativeElement;
    if (!el) {
      return [];
    }
    const pad = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    return Array.from(el.querySelectorAll<HTMLElement>('.name')).map((name) => name.offsetLeft - pad);
  }

  /** Ajoute des copies si l'écran est plus large que ce que la bande peut couvrir. */
  @HostListener('window:resize')
  fitCopies(): void {
    this.placeSun();
    const el = this.strip?.nativeElement;
    const offsets = this.offsets();
    const count = this.links().length;
    if (!el || !count || offsets.length < count * 2) {
      return;
    }
    const span = offsets[count] - offsets[0];
    const needed = Math.ceil(el.clientWidth / Math.max(span, 1)) + 3;
    if (needed > this.copies()) {
      this.copies.set(needed);
    }
  }

  /** Indice, dans la bande, du nom le plus proche du bord gauche. */
  private nearest(offsets: number[], left: number): number {
    let best = 0;
    offsets.forEach((offset, i) => {
      if (Math.abs(offset - left) < Math.abs(offsets[best] - left)) {
        best = i;
      }
    });
    return best;
  }

  private jumpTo(index: number): void {
    const el = this.strip?.nativeElement;
    const offsets = this.offsets();
    if (el && offsets[index] !== undefined) {
      this.stopGlide();
      el.scrollLeft = offsets[index];
    }
  }

  /** Amène un nom de la bande à gauche. */
  goTo(index: number): void {
    const offsets = this.offsets();
    if (offsets[index] !== undefined) {
      this.glideTo(offsets[index]);
    }
  }

  /** Amène une appli à gauche par le chemin le plus court, parmi ses copies dans la bande. */
  goToLink(linkIndex: number): void {
    const el = this.strip?.nativeElement;
    const offsets = this.offsets();
    const count = this.links().length;
    if (!el || !count) {
      return;
    }
    let best = -1;
    for (let band = linkIndex; band < offsets.length; band += count) {
      if (best < 0 || Math.abs(offsets[band] - el.scrollLeft) < Math.abs(offsets[best] - el.scrollLeft)) {
        best = band;
      }
    }
    this.goTo(best);
  }

  /**
   * Fait glisser la bande vers une position, avec un amorti qui ne dépend pas
   * de la fréquence d'affichage. Saute directement si les animations sont réduites.
   */
  private glideTo(left: number): void {
    const el = this.strip?.nativeElement;
    if (!el) {
      return;
    }
    if (this.reducedMotion()) {
      this.stopGlide();
      el.scrollLeft = left;
      return;
    }
    const running = this.scrollTarget !== null;
    this.scrollTarget = left;
    if (running) {
      return;
    }
    this.glidePosition = el.scrollLeft;
    this.lastFrame = performance.now();
    const step = (time: number) => {
      if (this.scrollTarget === null) {
        return;
      }
      const elapsed = Math.min(50, time - this.lastFrame);
      this.lastFrame = time;
      const delta = this.scrollTarget - this.glidePosition;
      if (Math.abs(delta) < 0.4) {
        el.scrollLeft = this.scrollTarget;
        this.scrollTarget = null;
        return;
      }
      this.glidePosition += delta * (1 - Math.exp(-elapsed / 120));
      el.scrollLeft = this.glidePosition;
      this.scrollFrame = requestAnimationFrame(step);
    };
    this.scrollFrame = requestAnimationFrame(step);
  }

  /** Avance ou recule d'un nom ; la boucle garantit qu'il y a toujours un voisin. */
  private stepBy(direction: number): void {
    const el = this.strip?.nativeElement;
    const offsets = this.offsets();
    if (el && offsets.length) {
      this.goTo(this.nearest(offsets, this.scrollTarget ?? el.scrollLeft) + direction);
    }
  }

  /**
   * Aimant : cale la bande sur un nom. Dans le sens du mouvement, un petit
   * déplacement suffit pour passer au nom suivant plutôt que de revenir en arrière.
   */
  private magnet(): void {
    const el = this.strip?.nativeElement;
    const offsets = this.offsets();
    if (!el || offsets.length < 2) {
      return;
    }
    const left = this.scrollTarget ?? el.scrollLeft;
    let before = 0;
    while (before < offsets.length - 2 && offsets[before + 1] <= left) {
      before++;
    }
    const progress = (left - offsets[before]) / Math.max(1, offsets[before + 1] - offsets[before]);
    const forward = this.wheelDirection > 0 ? progress > 0.12 : progress > 0.88;
    this.goTo(forward ? before + 1 : before);
  }

  private stopGlide(): void {
    this.scrollTarget = null;
    cancelAnimationFrame(this.scrollFrame);
  }

  /** L'utilisateur reprend la main (doigt, souris) : on arrête le glissement en cours. */
  onGrab(): void {
    this.stopGlide();
  }

  onScroll(): void {
    const el = this.strip?.nativeElement;
    const offsets = this.offsets();
    const count = this.links().length;
    if (!el || !count || offsets.length < count * 3) {
      return;
    }

    // Sorti de la copie du milieu : on saute d'une longueur de liste, invisible à l'œil.
    const span = offsets[count] - offsets[0];
    let shift = 0;
    if (el.scrollLeft < offsets[count] - 1) {
      shift = span;
    } else if (el.scrollLeft >= offsets[count * 2] - 1) {
      shift = -span;
    }
    if (shift) {
      if (this.scrollTarget !== null) {
        this.scrollTarget += shift;
        this.glidePosition += shift;
      }
      el.scrollLeft += shift;
    }

    // Le nom calé à gauche devient la sélection.
    const index = this.nearest(offsets, el.scrollLeft);
    this.selected.set(index % count);

    // Défilement libre terminé : on se recale sur le nom le plus proche.
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
    }
    if (this.scrollTarget === null && !this.wheelTimer) {
      this.idleTimer = setTimeout(() => {
        const settled = this.offsets();
        const at = this.nearest(settled, el.scrollLeft);
        if (this.scrollTarget === null && Math.abs(settled[at] - el.scrollLeft) > 1) {
          this.goTo(at);
        }
      }, 160);
    }
  }

  /** La molette fait défiler la bande librement ; à l'arrêt, l'aimant la cale sur un nom. */
  onWheel(event: WheelEvent): void {
    const el = this.strip?.nativeElement;
    if (!el) {
      return;
    }
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      // Geste horizontal (pavé tactile) : défilement natif, l'aimant suit à l'arrêt.
      this.stopGlide();
      return;
    }
    event.preventDefault();
    // deltaMode 1 = en lignes (certaines souris) : on convertit en pixels.
    const delta = event.deltaY * (event.deltaMode === 1 ? 32 : 1);
    if (!delta) {
      return;
    }
    this.wheelDirection = Math.sign(delta);
    this.glideTo((this.scrollTarget ?? el.scrollLeft) + delta * 1.15);
    if (this.wheelTimer) {
      clearTimeout(this.wheelTimer);
    }
    this.wheelTimer = setTimeout(() => {
      this.wheelTimer = null;
      this.magnet();
    }, 110);
  }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    // Avant le tri des champs : `Échap` marche aussi quand un curseur de la démo a la main.
    if (event.key === 'Escape' && this.demo.open()) {
      this.closeDemo();
      return;
    }
    if (target?.tagName === 'INPUT' || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    switch (event.key) {
      case 'ArrowRight':
        event.preventDefault();
        this.stepBy(1);
        break;
      case 'ArrowLeft':
        event.preventDefault();
        this.stepBy(-1);
        break;
      case 'd':
      case 'D':
        if (this.demo.open()) {
          this.closeDemo();
        } else {
          this.openDemo();
        }
        break;
      case 'w':
      case 'W':
        // Outil de test, en développement seulement : fait défiler les ciels (pluie, neige, orage...).
        if (isDevMode() && !this.demo.open()) {
          this.skyService.cyclePreview();
          this.refresh();
        }
        break;
      case 'h':
      case 'H':
        // Outil de test, en développement seulement : avance l'heure du ciel d'une heure.
        if (isDevMode() && !this.demo.open()) {
          this.skyService.advanceHour();
          this.refresh();
        }
        break;
      case 'c':
      case 'C':
        // Outil de test, en développement seulement : fait défiler la couverture nuageuse (0 à 100 %).
        if (isDevMode() && !this.demo.open()) {
          this.skyService.cycleCover();
          this.refresh();
        }
        break;
      case 'Enter': {
        // Sur l'icône, le navigateur ouvre déjà le lien.
        const link = this.current();
        if (link && target?.tagName !== 'A') {
          event.preventDefault();
          window.open(link.url, '_blank', 'noopener');
        }
        break;
      }
    }
  }

  // ---------- mode privé : une rafale de clics sur la marque ----------

  /**
   * Compte les clics rapprochés sur la marque et envoie le compte au serveur à
   * chaque clic : la bascule se fait dès le bon clic, sans attendre ni recharger.
   * Le bon nombre n'est connu que du serveur.
   */
  onBrandClick(): void {
    this.brandClicks += 1;
    if (this.brandTimer) {
      clearTimeout(this.brandTimer);
    }
    // Deux secondes sans clic remettent le compte à zéro.
    this.brandTimer = setTimeout(() => (this.brandClicks = 0), 2000);
    if (this.brandClicks >= 3) {
      this.hub.tap(this.brandClicks);
    }
  }
}
