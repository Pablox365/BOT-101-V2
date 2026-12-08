import { expect, it } from 'vitest';

import { applyH, invertH, solveHomography } from '../homography';

it('lleva los 4 puntos a su sitio y calcula los demás', () => {
  const src = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 8 }, { x: 10, y: 8 }];
  // trapecio: cámara inclinada
  const dst = [{ x: 100, y: 50 }, { x: 300, y: 55 }, { x: 60, y: 260 }, { x: 350, y: 250 }];
  const h = solveHomography(src, dst)!;
  for (let i = 0; i < 4; i++) {
    const p = applyH(h, src[i].x, src[i].y);
    expect(p.x).toBeCloseTo(dst[i].x, 6);
    expect(p.y).toBeCloseTo(dst[i].y, 6);
  }
  const inv = invertH(h)!;
  const q = applyH(inv, ...(Object.values(applyH(h, 3, 5)) as [number, number]));
  expect(q.x).toBeCloseTo(3, 6);
  expect(q.y).toBeCloseTo(5, 6);
});
