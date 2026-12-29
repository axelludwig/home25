import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MainComponent } from './layout/main/main.component';
import { FaviconService } from './core/services/favicon.service';
import { HttpService } from './core/services/http.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, MainComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent {
  title = 'home25';

  constructor(private http: HttpService, favicon: FaviconService) {
    favicon.start();
  }
}
