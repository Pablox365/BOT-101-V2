import { describe, expect, it } from 'vitest';

import { applyH, invertH, solveHomography } from '../homography';
import { CALIB_HOLES, findHoles, holeXY, lum, POCKET, readTray, TrayTracker } from '../tray';

/** Pinta una bandeja roja vista en perspectiva, con bolas blancas donde se diga. */
function render(balls: { x: number; y: number }[], w = 480, h = 360, extras = false) {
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
        if (extras) {
          // números pintados en blanco encima de cada agujero
          for (let n = 1; n <= 90; n++) {
            const p = holeXY(n);
            if (Math.abs(d.x - p.x) < 5 && d.y > p.y - 14 && d.y < p.y - 9) rgb = [245, 240, 235];
          }
          // brillo de la lámpara
          if ((d.x - 120) ** 2 + (d.y - 330) ** 2 < 14 ** 2) rgb = [250, 245, 240];
        }
      }
      for (const b of balls) if ((b.x - d.x) ** 2 + (b.y - d.y) ** 2 < 9.5 ** 2) rgb = [240, 238, 230];
      const i = (y * w + x) * 4;
      data[i] = rgb[0];
      data[i + 1] = rgb[1];
      data[i + 2] = rgb[2];
      data[i + 3] = 255;
    }
  }
  return { img: { data, width: w, height: h }, H, imgPts };
}

const refOf = (img: { data: Uint8ClampedArray; width: number; height: number }) => {
  const L = new Uint8Array(img.width * img.height);
  for (let k = 0; k < L.length; k++) L[k] = lum(img.data, k * 4);
  return { w: img.width, h: img.height, L };
};

describe('bandeja', () => {
  it('encuentra sola los agujeros del bingo vacío', () => {
    const { img, imgPts } = render([], 960, 720, true);
    const r = findHoles(img)!;
    expect(r).not.toBeNull();
    expect(r.matched).toBeGreaterThan(80);
    r.points.forEach((p, i) => {
      expect(Math.abs(p.x - imgPts[i].x)).toBeLessThan(0.006);
      expect(Math.abs(p.y - imgPts[i].y)).toBeLessThan(0.006);
    });
  });

  it('con la foto del bingo vacío no confunde números pintados ni brillos con bolas', () => {
    const empty = render([], 480, 360, true);
    const ref = refOf(empty.img);
    expect([...Array(91).keys()].filter((n) => readTray(empty.img, empty.H).holes[n] > 0.5).length).toBeGreaterThan(0); // sin foto: se confunde
    const e2 = readTray(empty.img, empty.H, ref);
    expect([...Array(91).keys()].filter((n) => e2.holes[n] > 0.5)).toEqual([]);
    expect(e2.loose).toEqual([]);
    const withBalls = render([holeXY(5), holeXY(40), { x: 250, y: 497 }], 480, 360, true);
    const r = readTray(withBalls.img, withBalls.H, ref);
    expect([...Array(91).keys()].filter((n) => r.holes[n] > 0.5)).toEqual([5, 40]);
    expect(r.loose.length).toBe(1);
  });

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
