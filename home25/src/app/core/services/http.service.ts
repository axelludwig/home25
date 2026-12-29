import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';

@Injectable({
    providedIn: 'root'
})
export class HttpService {
    private baseUrl = environment.apiBase;

    constructor(private http: HttpClient) { }

    getWeather(lat: number, lon: number) {
        return this.http.get(`${this.baseUrl}/weather?lat=${lat}&lon=${lon}`);
    }
}
