import { TestBed } from '@angular/core/testing';
import { DemoService, SCENES } from './demo.service';
import { SkyService } from './sky.service';

describe('DemoService', () => {
  const sun = { sunrise: 8 * 3600, sunset: 17 * 3600 };
  let demo: DemoService;
  let sky: SkyService;

  beforeEach(() => {
    demo = TestBed.inject(DemoService);
    sky = TestBed.inject(SkyService);
  });

  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 20; i++) demo.tick(0.05, sun);
  };

  it('parcourt toutes les scènes puis recommence, sans saut de nuages ni d’heure', () => {
    demo.start(sun, false);
    const seen = new Set<string>();
    let previous = demo.state();
    const total = SCENES.reduce((sum, scene) => sum + scene.seconds, 0);
    for (let i = 0; i < (total + 2) * 20; i++) {
      demo.tick(0.05, sun);
      const state = demo.state();
      seen.add(demo.label());
      const hours = Math.abs(state.clock - previous.clock) / 3600;
      expect(Math.min(hours, 24 - hours)).toBeLessThan(0.6);
      expect(Math.abs(state.cover - previous.cover)).toBeLessThan(0.08);
      previous = state;
    }
    expect(seen.size).toBe(SCENES.length);
    expect(demo.sceneIndex()).toBe(0);
  });

  it('passe par le coucher du soleil et rend la nuit', () => {
    demo.start(sun, true);
    expect(demo.night()).toBeFalse();
    while (demo.label() !== 'crépuscule') demo.step(1);
    expect(demo.time()).toBe('17:00');
    demo.step(1);
    expect(demo.night()).toBeTrue();
    expect(sky.read(null)?.stars).toBeTrue();
  });

  it('reste en pause avec les animations réduites', () => {
    demo.start(sun, true);
    const before = demo.state();
    run(3);
    expect(demo.playing()).toBeFalse();
    expect(demo.state()).toEqual(before);
  });

  it('un réglage met en pause, la lecture reprend ensuite', () => {
    demo.start(sun, false);
    run(1);
    demo.chooseFamily('storm');
    expect(demo.playing()).toBeFalse();
    expect(sky.read(null)?.effect).toBe('storm');
    demo.adjust({ cover: 0.3 });
    expect(sky.read(null)?.cover).toBe(0.3);
    demo.togglePlay();
    run(2);
    expect(sky.read(null)?.effect).toBe('none');
  });

  it('rend la vraie météo en se fermant', () => {
    demo.start(sun, false);
    expect(sky.previewing).toBeTrue();
    demo.stop();
    expect(sky.previewing).toBeFalse();
    expect(sky.read(null)).toBeNull();
    expect(demo.night()).toBeNull();
  });
});
