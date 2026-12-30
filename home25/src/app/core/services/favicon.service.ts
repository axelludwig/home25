import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Inject, Injectable, NgZone, PLATFORM_ID } from '@angular/core';
import { DemoService } from './demo.service';
import { RESTING, STEP_MS, daySequence, frameSvg, nightSequence } from '../favicon/favicon-frames';

/** Au-delà, on ne rattrape pas le retard : l'onglet dormait, on reprend simplement le fil. */
const MAX_CATCH_UP = 240;

/**
 * Anime l'icône de l'onglet : le nuage cligne des yeux et tire des têtes le jour, il dort de 20 h
 * à 7 h (la même règle que la teinte de ciel par défaut d'`index.html`).
 *
 * Le mode démo l'endort et le réveille avec son propre soleil.
 * `?icon=night` ou `?icon=day` force l'un ou l'autre, pour prévisualiser.
 *
 * Un onglet en arrière-plan ne réveille ses minuteries qu'une fois par seconde, puis une fois par
 * minute : on avance donc d'après l'horloge et on saute les images manquées, pour que l'animation
 * garde son rythme au lieu de passer au ralenti.
 */
@Injectable({ providedIn: 'root' })
export class FaviconService {
  private link: HTMLLinkElement | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private forced: 'day' | 'night' | null = null;
  private stillOnly = false;

  /** Images à venir, une par pas. */
  private queue: string[] = [];
  private queueIsNight = false;
  private lastDay = '';
  private lastNight = '';
  private lastStep = 0;
  private shown = '';
  private readonly urls = new Map<string, string>();

  constructor(
    @Inject(PLATFORM_ID) private platformId: object,
    @Inject(DOCUMENT) private document: Document,
    private zone: NgZone,
    private demo: DemoService
  ) {}

  start(): void {
    if (!isPlatformBrowser(this.platformId) || this.timer) {
      return;
    }
    try {
      const forced = new URLSearchParams(globalThis.location?.search ?? '').get('icon');
      this.forced = forced === 'day' || forced === 'night' ? forced : null;
      this.stillOnly = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    } catch {
      /* navigateur sans ces API : icône animée, heure réelle */
    }
    this.lastStep = Date.now();
    this.advance(1);
    // Hors de la zone d'Angular : quatre réveils par seconde ne doivent ni relancer la détection
    // de changements, ni empêcher l'application de se déclarer stable.
    this.zone.runOutsideAngular(() => {
      this.timer = setInterval(() => this.onTimer(), STEP_MS);
    });
  }

  private onTimer(): void {
    const steps = Math.floor((Date.now() - this.lastStep) / STEP_MS);
    if (steps < 1) {
      return;
    }
    this.lastStep += steps * STEP_MS;
    this.advance(steps);
  }

  private isNight(): boolean {
    if (this.forced) {
      return this.forced === 'night';
    }
    const demoNight = this.demo.night();
    if (demoNight !== null) {
      return demoNight;
    }
    const hour = new Date().getHours();
    return hour < 7 || hour >= 20;
  }

  /** Avance de `steps` pas et montre l'image sur laquelle on tombe. */
  private advance(steps: number): void {
    const night = this.isNight();
    if (this.stillOnly) {
      this.show(night ? RESTING.night : RESTING.day);
      return;
    }
    let left = Math.min(steps, MAX_CATCH_UP);
    for (;;) {
      if (this.queue.length === 0 || this.queueIsNight !== night) {
        this.refill(night);
      }
      if (left <= this.queue.length) {
        this.show(this.queue[left - 1]);
        this.queue.splice(0, left);
        return;
      }
      left -= this.queue.length;
      this.queue = [];
    }
  }

  private refill(night: boolean): void {
    const sequence = night ? nightSequence(this.lastNight) : daySequence(this.lastDay);
    if (night) {
      this.lastNight = sequence.pick;
    } else {
      this.lastDay = sequence.pick;
    }
    this.queue = [...sequence.frames];
    this.queueIsNight = night;
  }

  private show(name: string): void {
    if (name === this.shown) {
      return;
    }
    this.shown = name;
    let url = this.urls.get(name);
    if (!url) {
      url = 'data:image/svg+xml,' + encodeURIComponent(frameSvg(name));
      this.urls.set(name, url);
    }
    this.iconLink().href = url;
  }

  /**
   * La seule balise d'icône de la page. Les icônes fixes d'`index.html` sont retirées : avec
   * plusieurs candidates, le navigateur n'affiche pas forcément celle qu'on met à jour.
   */
  private iconLink(): HTMLLinkElement {
    if (!this.link) {
      this.document.head.querySelectorAll('link[rel~="icon"]').forEach((other) => other.remove());
      this.link = this.document.createElement('link');
      this.link.rel = 'icon';
      this.link.type = 'image/svg+xml';
      this.document.head.appendChild(this.link);
    }
    return this.link;
  }
}
