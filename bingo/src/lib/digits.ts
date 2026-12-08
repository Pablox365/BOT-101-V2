/**
 * Limpia la foto de un cartón para que el OCR solo vea los números:
 * quita las líneas de la cuadrícula, los recuadros de color y los textos
 * pequeños (serie, número de cartón...) y deja los dígitos en negro sobre blanco.
 *
 * Funciona con cualquier tamaño de foto: busca el tamaño de letra que más se
 * repite (el de los 15 números) y se queda con las manchas de ese tamaño.
 */
export function isolateDigits(gray: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  // 1) Umbral adaptativo: oscuro = más oscuro que su alrededor.
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(8, Math.round(Math.max(w, h) / 40));
  const dark = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const sum =
        integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      dark[y * w + x] = gray[y * w + x] < mean * 0.82 - 4 ? 1 : 0;
    }
  }

  // 1b) Borramos las líneas largas de la cuadrícula, para que los números que
  // las tocan no queden pegados a ellas.
  const eraseRuns = (horizontal: boolean, minRun: number) => {
    const outer = horizontal ? h : w;
    const inner = horizontal ? w : h;
    const idx = horizontal ? (o: number, i: number) => o * w + i : (o: number, i: number) => i * w + o;
    for (let o = 0; o < outer; o++) {
      let start = -1;
      for (let i = 0; i <= inner; i++) {
        const on = i < inner && dark[idx(o, i)] === 1;
        if (on && start < 0) start = i;
        if (!on && start >= 0) {
          if (i - start >= minRun) for (let k = start; k < i; k++) dark[idx(o, k)] = 0;
          start = -1;
        }
      }
    }
  };
  eraseRuns(true, Math.round(r * 2.5));
  eraseRuns(false, r * 4);

  // 2) Manchas conectadas.
  const labels = new Int32Array(w * h);
  const comps: { x0: number; y0: number; x1: number; y1: number; n: number }[] = [];
  const stack = new Int32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!dark[i] || labels[i]) continue;
    const id = comps.length + 1;
    const c = { x0: w, y0: h, x1: 0, y1: 0, n: 0 };
    let sp = 0;
    stack[sp++] = i;
    labels[i] = id;
    while (sp) {
      const p = stack[--sp];
      const px = p % w;
      const py = (p - px) / w;
      c.n++;
      if (px < c.x0) c.x0 = px;
      if (px > c.x1) c.x1 = px;
      if (py < c.y0) c.y0 = py;
      if (py > c.y1) c.y1 = py;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = py + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx;
          if (nx < 0 || nx >= w) continue;
          const q = ny * w + nx;
          if (dark[q] && !labels[q]) {
            labels[q] = id;
            stack[sp++] = q;
          }
        }
      }
    }
    comps.push(c);
  }

  // 3) Candidatos a dígito: ni muy pequeños ni muy grandes, ni alargados como una línea
  // (hasta 2,6 veces más anchos que altos: dos cifras pegadas).
  const minH = h * 0.012;
  const maxH = h * 0.3;
  const cand = comps
    .map((c, i) => ({ ...c, id: i + 1, cw: c.x1 - c.x0 + 1, ch: c.y1 - c.y0 + 1 }))
    .filter((c) => c.ch >= minH && c.ch <= maxH && c.cw / c.ch <= 2.6 && c.cw / c.ch >= 0.08 && c.n / (c.cw * c.ch) > 0.12);

  // 4) La altura más repetida es la de los números del cartón.
  let bestH = 0;
  let bestCount = 0;
  for (const c of cand) {
    const count = cand.filter((o) => o.ch >= c.ch * 0.8 && o.ch <= c.ch * 1.25).length;
    if (count > bestCount || (count === bestCount && c.ch > bestH)) [bestH, bestCount] = [c.ch, count];
  }
  const keep = new Uint8Array(comps.length + 1);
  for (const c of cand) if (c.ch >= bestH * 0.75 && c.ch <= bestH * 1.3) keep[c.id] = 1;

  // 5) Imagen limpia: 0 = tinta, 255 = papel.
  const out = new Uint8Array(w * h).fill(255);
  for (let i = 0; i < w * h; i++) if (labels[i] && keep[labels[i]]) out[i] = 0;
  return out;
}
