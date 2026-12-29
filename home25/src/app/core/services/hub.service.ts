import { Inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { environment } from '../../../environments/environment';

export interface HubLink {
    label: string;
    url: string;
    description: string;
    /** Nom d'icône ASCII ; par défaut, déduit du label. */
    icon?: string;
}

interface LinksResponse {
    authed: boolean;
    public: HubLink[];
    private: HubLink[];
}

/** Liens privés mémorisés sur un appareil déverrouillé. */
const PRIVATE_KEY = 'hub_private';
/** Liens publics de la dernière visite, pour afficher la bonne liste dès l'ouverture. */
const PUBLIC_KEY = 'hub_public';

@Injectable({ providedIn: 'root' })
export class HubService {
    /** Liens publics, visibles par tous. */
    readonly publicLinks = signal<HubLink[]>([]);
    /** Liens privés, servis par le backend uniquement après authentification. */
    readonly privateLinks = signal<HubLink[]>([]);
    readonly unlocked = signal(false);

    private base = environment.apiBase;

    // Évite un menu vide si l'API est injoignable.
    private fallback: HubLink[] = [
        { label: 'cloud', url: 'https://cloud.linkenparis.com', description: 'my personal cloud' },
        { label: 'fossason', url: 'https://fossason.linkenparis.com', description: 'music discord bot' }
    ];

    constructor(
        @Inject(PLATFORM_ID) private platformId: object,
        private http: HttpClient
    ) {
        if (isPlatformBrowser(this.platformId)) {
            this.restore();
            this.load();
        }
    }

    /**
     * Réaffiche tout de suite la liste de la dernière visite, privée comprise sur un
     * appareil déjà déverrouillé. Le serveur confirme ou corrige juste après.
     */
    private restore(): void {
        try {
            const publics = JSON.parse(localStorage.getItem(PUBLIC_KEY) ?? 'null');
            if (!Array.isArray(publics) || !publics.length) {
                // Sans la liste publique, afficher les seuls liens privés ferait sauter la sélection.
                return;
            }
            this.publicLinks.set(publics);
            const privates = JSON.parse(localStorage.getItem(PRIVATE_KEY) ?? 'null');
            if (Array.isArray(privates) && privates.length) {
                this.privateLinks.set(privates);
                this.unlocked.set(true);
            }
        } catch {
            /* stockage indisponible ou illisible : on attend le serveur */
        }
    }

    /** Applique l'état donné par le serveur et le mémorise pour la prochaine ouverture. */
    private apply(authed: boolean, links: HubLink[]): void {
        const next = authed ? links : [];
        if (JSON.stringify(next) !== JSON.stringify(this.privateLinks())) {
            this.privateLinks.set(next);
        }
        this.unlocked.set(authed);
        try {
            if (authed) {
                localStorage.setItem(PRIVATE_KEY, JSON.stringify(links));
            } else {
                localStorage.removeItem(PRIVATE_KEY);
            }
        } catch {
            /* stockage indisponible : l'état reste porté par le cookie */
        }
    }

    load(): void {
        this.http
            .get<LinksResponse>(`${this.base}/links`, { withCredentials: true })
            .subscribe({
                next: (res) => {
                    const publics = res.public?.length ? res.public : this.fallback;
                    // Liste inchangée : on ne touche à rien, pour ne pas redessiner la bande.
                    if (JSON.stringify(publics) !== JSON.stringify(this.publicLinks())) {
                        this.publicLinks.set(publics);
                    }
                    try {
                        localStorage.setItem(PUBLIC_KEY, JSON.stringify(publics));
                    } catch {
                        /* stockage indisponible */
                    }
                    this.apply(!!res.authed, res.private ?? []);
                },
                error: () => {
                    if (!this.publicLinks().length) {
                        this.publicLinks.set(this.fallback);
                    }
                }
            });
    }

    /**
     * Envoie au serveur le nombre de clics d'une rafale sur la marque. Lui seul
     * sait quel nombre bascule entre public et privé.
     */
    tap(taps: number): void {
        this.http
            .post<{ ok: boolean; authed?: boolean; private?: HubLink[] }>(
                `${this.base}/tap`,
                { taps },
                { withCredentials: true }
            )
            .subscribe({
                next: (res) => {
                    // Seul le bon nombre de clics change l'état ; les autres réponses sont ignorées.
                    if (res.ok) {
                        this.apply(!!res.authed, res.private ?? []);
                    }
                },
                error: () => {
                    /* serveur injoignable : rien ne change */
                }
            });
    }

    logout(): void {
        this.http
            .post(`${this.base}/logout`, {}, { withCredentials: true })
            .subscribe(() => {
                this.apply(false, []);
            });
    }
}
