import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { Coordinates } from './geo.service';
import { WeatherResponse } from './store.service';

@Injectable({ providedIn: 'root' })
export class WeatherService {
    // Le proxy backend garde la clé OpenWeather côté serveur.
    private urlBase = `${environment.apiBase}/weather`;

    constructor(private http: HttpClient) { }

    /** Sans position, le serveur situe le visiteur d'après son adresse IP. */
    getWeather(coords: Coordinates | null): Observable<WeatherResponse> {
        const query = coords ? `?lat=${coords.latitude}&lon=${coords.longitude}` : '';
        return this.http.get<WeatherResponse>(`${this.urlBase}${query}`);
    }
}
