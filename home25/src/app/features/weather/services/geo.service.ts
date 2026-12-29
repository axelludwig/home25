// src/app/services/geolocation.service.ts
import { Injectable, Inject, PLATFORM_ID } from '@angular/core';
import { Observable } from 'rxjs';
import { isPlatformBrowser } from '@angular/common';

export interface Coordinates {
    latitude: number;
    longitude: number;
}

/** Au-delà de cette marge d'erreur annoncée, la position du navigateur est ignorée. */
const PRECISE_METERS = 1000;

@Injectable({ providedIn: 'root' })
export class GeolocationService {

    constructor(@Inject(PLATFORM_ID) private platformId: Object) { }

    // ngOnInit() {
    //     this.getCurrentPosition().subscribe({
    //         next: (coords) => {
    //             this.coords = coords;
    //         },
    //         error: (err) => {
    //             console.error('Error getting location:', err);
    //         }
    //     });
    // }

    /**
     * Position pour la météo. Le navigateur n'est cru que s'il annonce une position
     * précise (GPS d'un téléphone) : sur un ordinateur, il devine d'après le réseau
     * et se trompe souvent de ville. Dans tous les autres cas, la réponse est `null` :
     * le serveur situe alors le visiteur d'après son adresse IP.
     */
    getCurrentPosition(): Observable<Coordinates | null> {
        return new Observable<Coordinates | null>(observer => {
            const done = (coords: Coordinates | null) => {
                observer.next(coords);
                observer.complete();
            };
            if (!isPlatformBrowser(this.platformId) || !('geolocation' in navigator)) {
                done(null);
                return;
            }

            navigator.geolocation.getCurrentPosition(
                pos =>
                    done(
                        pos.coords.accuracy <= PRECISE_METERS
                            ? { latitude: pos.coords.latitude, longitude: pos.coords.longitude }
                            : null
                    ),
                () => done(null),
                {
                    enableHighAccuracy: true,
                    timeout: 5000,
                    maximumAge: 0
                }
            );
        });
    }
}
