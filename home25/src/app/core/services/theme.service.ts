import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Inject, Injectable, PLATFORM_ID, signal } from '@angular/core';

export type Skin = 'flat' | 'original' | 'terminal';

const SKINS: Skin[] = ['flat', 'original', 'terminal'];

@Injectable({ providedIn: 'root' })
export class ThemeService {
    readonly skin = signal<Skin>('flat');
    // v2 : le skin par défaut est passé à « flat », on repart d'un choix vierge.
    private storageKey = 'hub_skin_v3';

    constructor(
        @Inject(PLATFORM_ID) private platformId: object,
        @Inject(DOCUMENT) private document: Document
    ) {
        if (isPlatformBrowser(this.platformId)) {
            let saved: Skin = 'flat';
            try {
                const stored = localStorage.getItem(this.storageKey);
                if (SKINS.includes(stored as Skin)) {
                    saved = stored as Skin;
                }
            } catch {
                /* localStorage indisponible : on garde la valeur par défaut */
            }
            this.apply(saved);
        }
    }

    set(skin: Skin): void {
        this.apply(skin);
    }

    toggle(): void {
        this.apply(SKINS[(SKINS.indexOf(this.skin()) + 1) % SKINS.length]);
    }

    private apply(skin: Skin): void {
        this.skin.set(skin);
        this.document.documentElement.setAttribute('data-skin', skin);
        try {
            localStorage.setItem(this.storageKey, skin);
        } catch {
            /* ignore */
        }
    }
}
