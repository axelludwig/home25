import { Component, computed, inject } from '@angular/core';
import { HubLink, HubService } from '../../core/services/hub.service';

@Component({
  selector: 'app-menu',
  imports: [],
  templateUrl: './menu.component.html',
  styleUrl: './menu.component.scss'
})
export class MenuComponent {
  private hub = inject(HubService);

  // Les liens privés rejoignent le menu uniquement une fois déverrouillé.
  links = computed<HubLink[]>(() =>
    this.hub.unlocked()
      ? [...this.hub.publicLinks(), ...this.hub.privateLinks()]
      : this.hub.publicLinks()
  );

  hoveredDescription = '';

  onHover(link: HubLink): void {
    this.hoveredDescription = link.description;
  }

  onLeave(): void {
    this.hoveredDescription = '';
  }
}
