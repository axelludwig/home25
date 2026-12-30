import { Component, computed, inject, output } from '@angular/core';
import { DemoService } from '../../core/services/demo.service';

const DAY = 24 * 3600;

/** Barre du mode démo, à la place des raccourcis en bas d'écran. */
@Component({
  selector: 'app-demo-bar',
  templateUrl: './demo-bar.component.html',
  styleUrl: './demo-bar.component.scss',
  // `Entrée` sur un bouton de la barre ne doit pas ouvrir l'appli sélectionnée.
  host: { '(keydown.enter)': '$event.stopPropagation()' }
})
export class DemoBarComponent {
  readonly demo = inject(DemoService);
  readonly closed = output<void>();

  readonly families = [
    { key: 'clear', label: 'dégagé' },
    { key: 'clouds', label: 'nuages' },
    { key: 'overcast', label: 'couvert' },
    { key: 'drizzle', label: 'bruine' },
    { key: 'rain', label: 'pluie' },
    { key: 'storm', label: 'orage' },
    { key: 'snow', label: 'neige' },
    { key: 'fog', label: 'brouillard' }
  ];

  readonly minutes = computed(() => Math.floor(this.demo.state().clock / 60));
  readonly cover = computed(() => Math.round(this.demo.state().cover * 100));
  readonly wind = computed(() => Math.round(this.demo.state().wind));
  /** Place du lever et du coucher sur le curseur d'heure, de 0 à 1. */
  readonly marks = computed(() => [this.demo.sun().sunrise / DAY, this.demo.sun().sunset / DAY]);

  value(event: Event): number {
    return Number((event.target as HTMLInputElement).value);
  }
}
