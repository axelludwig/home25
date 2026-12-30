import { Component, input } from '@angular/core';
import { SunView } from '../../core/sky/sun';

/**
 * La lueur floue du soleil ou de la lune, et les couleurs du lever et du coucher, derrière la nappe
 * de nuages. Tout est coupé à la ligne d'horizon : le soleil se couche derrière elle.
 */
@Component({
  selector: 'app-sky-sun',
  template: `
    @if (view(); as v) {
    <div class="sky" [style.height.px]="v.horizon">
      <i class="haze" [style.--glow]="v.glow"></i>
      <svg width="100%" height="100%">
        <radialGradient id="sun-blur">
          <stop offset="0" [attr.stop-color]="v.color" stop-opacity="0.95" />
          <stop offset="0.13" [attr.stop-color]="v.color" stop-opacity="0.85" />
          <stop offset="0.27" [attr.stop-color]="v.color" stop-opacity="0.5" />
          <stop offset="0.5" [attr.stop-color]="v.color" stop-opacity="0.2" />
          <stop offset="0.75" [attr.stop-color]="v.color" stop-opacity="0.06" />
          <stop offset="1" [attr.stop-color]="v.color" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="moon-blur">
          <stop offset="0" stop-color="#e6edf2" stop-opacity="0.8" />
          <stop offset="0.2" stop-color="#e6edf2" stop-opacity="0.5" />
          <stop offset="0.5" stop-color="#e6edf2" stop-opacity="0.14" />
          <stop offset="1" stop-color="#e6edf2" stop-opacity="0" />
        </radialGradient>
        <g class="star" [style.opacity]="v.sun.opacity">
          <circle r="5.5" fill="url(#sun-blur)" [attr.opacity]="v.halo" [attr.transform]="place(v.sun)" />
        </g>
        <g class="star" [style.opacity]="v.moon.opacity">
          <circle r="3.6" fill="url(#moon-blur)" [attr.transform]="place(v.moon)" />
        </g>
      </svg>
    </div>
    <i class="ground" [style.top.px]="v.horizon" [style.--glow]="v.glow"></i>
    }
  `,
  styles: [
    `
      :host {
        position: fixed;
        inset: 0;
        z-index: 0;
        overflow: hidden;
        pointer-events: none;
      }
      .sky {
        position: absolute;
        inset: 0 0 auto;
        overflow: hidden;
      }
      .haze {
        position: absolute;
        inset: 38% 0 0;
        background: linear-gradient(to top, #ffa65c, #f0705a 24%, rgb(217 88 106 / 0.45) 55%, rgb(217 88 106 / 0));
        opacity: calc(0.9 * var(--glow));
      }
      .ground {
        position: absolute;
        inset: 0;
        background: #d9586a;
        opacity: calc(0.45 * var(--glow));
      }
      svg {
        position: absolute;
        inset: 0;
      }
      .star {
        transition: opacity 0.5s linear;
      }
      @media (prefers-reduced-motion: reduce) {
        .star {
          transition: none;
        }
      }
    `
  ],
  host: { 'aria-hidden': 'true' }
})
export class SkySunComponent {
  readonly view = input<SunView | null>(null);

  place({ x, y, radius }: { x: number; y: number; radius: number }): string {
    return `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${radius.toFixed(1)})`;
  }
}
