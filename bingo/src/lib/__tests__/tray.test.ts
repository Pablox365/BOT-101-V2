import { describe, expect, it } from 'vitest';

import { applyH, invertH, solveHomography } from '../homography';
import { CALIB_HOLES, holeXY, POCKET, readTray, TrayTracker } from '../tray';

/** Pinta una bandeja roja vista en perspectiva, con bolas blancas donde se diga. */
function render(balls: { x: number; y: number }[], w = 480, h = 360) {
  const imgPts = [
    { x: 0.28, y: 0.3 },
    { x: 0.72, y: 0.3 },
    { x: 0.2, y: 0.78 },
    { x: 0.8, y: 0.78 },
  ];
  const H = solveHomography(CALIB_HOLES.map((n) => holeXY(n)), imgPts)!;
  const inv = invertH(H)!;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = applyH(inv, (x + 0.5) / w, (y + 0.5) / h);
      let rgb = [40, 90, 40]; // mantel
      if (d.x > 40 && d.x < 360 && d.y > 226 && d.y < 542) {
        rgb = [200, 16, 46];
        for (let n = 1; n <= 90; n++) {
          const p = holeXY(n);
          if ((p.x - d.x) ** 2 + (p.y - d.y) ** 2 < 49) rgb = [110, 6, 20];
        }
        // números impresos en la bandeja (blancos pero pequeños)
      }
      for (const b of balls) if ((b.x - d.x) ** 2 + (b.y - d.y) ** 2 < 9.5 ** 2) rgb = [240, 238, 230];
      const i = (y * w + x) * 4;
      data[i] = rgb[0];
      data[i + 1] = rgb[1];
      data[i + 2] = rgb[2];
      data[i + 3] = 255;
    }
  }
  return { img: { data, width: w, height: h }, H };
}

describe('bandeja', () => {
  it('ve las bolas en sus agujeros, la suelta y la de la salida', () => {
    const { img, H } = render([holeXY(23), holeXY(77), holeXY(24), { x: 300, y: 495 }, POCKET]);
    const r = readTray(img, H);
    const occ = [...Array(91).keys()].filter((n) => r.holes[n] > 0.5);
    expect(occ).toEqual([23, 24, 77]);
    expect(r.pocket).toBeGreaterThan(0.45);
    expect(r.loose.length).toBe(1);
    expect(Math.abs(r.loose[0].x - 300)).toBeLessThan(5);
  });

  it('sigue a una bola que rueda', () => {
    const t = new TrayTracker();
    let id = -1;
    for (let x = 80; x <= 200; x += 12) {
      const { img, H } = render([{ x, y: 498 }]);
      t.update(readTray(img, H));
      expect(t.loose.length).toBe(1);
      if (id < 0) id = t.loose[0].id;
      expect(t.loose[0].id).toBe(id);
    }
    expect(t.occupied.size).toBe(0);
  });
});
