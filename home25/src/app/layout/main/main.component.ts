import { Component } from '@angular/core';
import { FlatScreenComponent } from '../flat/flat-screen.component';

/** Le hub n'a plus qu'un seul habillage : l'écran flat. */
@Component({
  selector: 'app-main',
  imports: [FlatScreenComponent],
  templateUrl: './main.component.html',
  styleUrls: ['./main.component.scss']
})
export class MainComponent {}
