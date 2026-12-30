import { TestBed } from '@angular/core/testing';
import { SkyService } from '../services/sky.service';
import { sunView } from './sun';

describe('sunView', () => {
  const frame = { left: 480, right: 1380, top: 225, horizon: 835 };
  // Sans météo, le lever est à 7 h et le coucher à 19 h.
  const at = (hour: number, family = 'clear', cover = 0) => {
    const service = TestBed.inject(SkyService);
    service.setPreview({ family, cover, clock: hour * 3600 });
    return sunView(service.read(null)!, frame);
  };

  it('va du coin gauche au coin droit du rectangle, au plus haut à midi', () => {
    const [rise, noon, set] = [at(7), at(13), at(19)];
    expect(rise.sun.x - rise.sun.radius).toBeCloseTo(480, 0);
    expect(rise.sun.y).toBeCloseTo(835, 0);
    expect(noon.sun.x).toBeCloseTo(930, 0);
    expect(noon.sun.y).toBeLessThan(290);
    expect(set.sun.x + set.sun.radius).toBeCloseTo(1380, 0);
    expect(set.sun.y).toBeCloseTo(835, 0);
  });

  it('passe sous l’horizon après le coucher, puis laisse la place à la lune', () => {
    const dusk = at(19.4);
    expect(dusk.sun.y).toBeGreaterThan(835);
    const night = at(1);
    expect(night.sun.opacity).toBe(0);
    expect(night.moon.opacity).toBeCloseTo(1, 1);
    expect(night.moon.x).toBeCloseTo(930, 0);
    expect(at(13).moon.opacity).toBe(0);
  });

  it('s’efface sous un ciel couvert et sous l’orage', () => {
    expect(at(13, 'clear', 0.3).sun.opacity).toBe(1);
    expect(at(13, 'overcast', 1).sun.opacity).toBeLessThan(0.3);
    expect(at(13, 'storm', 0.95).sun.opacity).toBeLessThan(0.1);
  });
});
