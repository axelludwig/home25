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
import { HubLink, HubService } from '../../core/services/hub.service';
import { Sky, SkyService } from '../../core/services/sky.service';
import { AsciiStageComponent } from '../../features/ascii-stage/ascii-stage.component';
import { SkyBackdropComponent } from '../../features/sky-backdrop/sky-backdrop.component';
import { StoreService } from '../../features/weather/services/store.service';

/**
 * Écran « flat » : grands noms sur une bande à défilement latéral, icône ASCII
 * en volume, fond en aplat qui suit la couleur du ciel, sous une nappe de nuages.
 */
@Component({
  selector: 'app-flat-screen',
  imports: [AsciiStageComponent, SkyBackdropComponent],
  templateUrl: './flat-screen.component.html',
  styleUrl: './flat-screen.component.scss'
})
export class FlatScreenComponent implements OnInit, OnDestroy {
  readonly hub = inject(HubService);
  readonly store = inject(StoreService);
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

  @ViewChild('strip') private strip?: ElementRef<HTMLElement>;

  private tick: ReturnType<typeof setInterval> | null = null;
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
  }

  /** Largeur réservée à la météo, en caractères : celle du texte de la dernière visite. */
  weatherWidth = 29;

  /** Ligne météo, par exemple « paris 10°C · overcast clouds » ; vide tant qu'elle charge. */
  weatherText(): string {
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
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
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
      case 'w':
      case 'W':
        // Outil de test, en développement seulement : fait défiler les ciels (pluie, neige, orage...).
        if (isDevMode()) {
          this.skyService.cyclePreview();
          this.refresh();
        }
        break;
      case 'h':
      case 'H':
        // Outil de test, en développement seulement : avance l'heure du ciel d'une heure.
        if (isDevMode()) {
          this.skyService.advanceHour();
          this.refresh();
        }
        break;
      case 'c':
      case 'C':
        // Outil de test, en développement seulement : fait défiler la couverture nuageuse (0 à 100 %).
        if (isDevMode()) {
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
