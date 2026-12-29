import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { WeatherResponse } from './store.service';

@Injectable({ providedIn: 'root' })
export class WeatherService {
    // Le proxy backend garde la clé OpenWeather côté serveur.
    private urlBase = `${environment.apiBase}/weather`;

    constructor(private http: HttpClient) { }

    getWeather(lat: number, lon: number): Observable<WeatherResponse> {
        return this.http.get<WeatherResponse>(`${this.urlBase}?lat=${lat}&lon=${lon}`);
    }
}
