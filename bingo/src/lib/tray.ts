import { applyH, fitHomography, solveHomography, type H, type Pt } from './homography';

/**
 * Geometría del bingo de casa (en las coordenadas del dibujo, ver Machine.tsx)
 * y lectura de la bandeja con la cámara: qué agujeros tienen bola, bolas
 * sueltas rodando y si hay una bola esperando abajo en la salida.
 */

// Medido en el bingo de verdad: filas y columnas a la misma distancia, y el
// canal central ocupa el sitio de dos columnas.
export const STEP = 29;
const COL_X = [0, 1, 2, 3, 4, 6, 7, 8, 9, 10].map((i) => 55 + i * STEP);
const ROW_Y0 = 252;
export const holeXY = (n: number): Pt => ({ x: COL_X[(n - 1) % 10], y: ROW_Y0 + Math.floor((n - 1) / 10) * STEP });
export const POCKET: Pt = { x: 200, y: 520 };
/** Zona del dibujo que vigila la cámara: la bandeja y el hueco de salida. */
export const TRAY = { x0: 40, y0: 226, x1: 360, y1: 542 };
/** Agujeros que se marcan al ajustar la cámara. */
export const CALIB_HOLES = [1, 10, 81, 90] as const;

const HOLE_R = 7;
const BALL_R = 9.5;
const GRID = 2; // resolución del análisis, en unidades del dibujo

export type TrayRead = {
  /** Por agujero (índice = número), cuánto parece haber una bola (0-1). */
  holes: Float32Array;
  /** Bolas fuera de los agujeros (rodando, caídas...), en coordenadas del dibujo. */
  loose: Pt[];
  /** Cuánto parece haber una bola en la salida de abajo (0-1). */
  pocket: number;
  /** Ha cambiado demasiado de golpe (una mano delante, cambio de luz…): mejor no hacer caso. */
  busy?: boolean;
};

/**
 * `h` lleva coordenadas del dibujo a coordenadas normalizadas de la imagen (0-1).
 * `img` es un fotograma de la cámara.
 */
export type Img = { data: Uint8ClampedArray; width: number; height: number };

/** Foto del bingo vacío (brillo de cada píxel), con la que se compara cada fotograma. */
export type EmptyRef = { w: number; h: number; L: Uint8Array };

export const lum = (d: Uint8ClampedArray, i: number) => (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0;

export function readTray(img: Img, h: H, ref: EmptyRef | null = null): TrayRead {
  const { data, width: w, height: ht } = img;
  const R = ref && ref.w === w && ref.h === ht ? ref.L : null;
  const D = new Int16Array(Math.ceil((TRAY.x1 - TRAY.x0) / GRID) * Math.ceil((TRAY.y1 - TRAY.y0) / GRID));
  const cols = Math.ceil((TRAY.x1 - TRAY.x0) / GRID);
  const rows = Math.ceil((TRAY.y1 - TRAY.y0) / GRID);

  // 1) Muestreamos la bandeja enderezada: blanco = bola.
  const L = new Uint8Array(cols * rows);
  const S = new Uint8Array(cols * rows);
  const valid = new Uint8Array(cols * rows);
  const hist = new Uint32Array(256);
  let count = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = applyH(h, TRAY.x0 + c * GRID + GRID / 2, TRAY.y0 + r * GRID + GRID / 2);
      const x = Math.round(p.x * w);
      const y = Math.round(p.y * ht);
      if (x < 0 || y < 0 || x >= w || y >= ht) continue;
      const i = (y * w + x) * 4;
      const mx = Math.max(data[i], data[i + 1], data[i + 2]);
      const mn = Math.min(data[i], data[i + 1], data[i + 2]);
      const l = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      const k = r * cols + c;
      L[k] = l;
      S[k] = mx - mn;
      if (R) D[k] = R[y * w + x];
      valid[k] = 1;
      hist[l]++;
      count++;
    }
  }
  // Las bolas son lo más claro de la bandeja (que es roja u oscura).
  let acc = 0;
  let p97 = 255;
  for (let v = 255; v >= 0; v--) {
    acc += hist[v];
    if (acc > count * 0.03) {
      p97 = v;
      break;
    }
  }
  const white = new Uint8Array(cols * rows);
  let busy = false;
  if (R) {
    // Con la foto del bingo vacío: bola = lo que se ha vuelto mucho más claro y blanco desde entonces.
    // (Los números pintados y los brillos de la lámpara ya estaban en la foto.)
    // El iPhone cambia la exposición solo: medimos cuánto y lo descontamos.
    const gs: number[] = [];
    for (let k = 0; k < D.length; k += 5) if (valid[k] && D[k] > 15) gs.push(L[k] / D[k]);
    gs.sort((a, b) => a - b);
    const gain = gs.length ? gs[gs.length >> 1] : 1;
    let changed = 0;
    for (let k = 0; k < white.length; k++) {
      if (!valid[k]) continue;
      const expect = D[k] * gain;
      if (Math.abs(L[k] - expect) > 35) changed++;
      white[k] = L[k] > expect * 1.45 + 30 && L[k] > 110 && S[k] < 70 ? 1 : 0;
    }
    // Si cambia más de un 15% de la bandeja a la vez, hay algo delante (una mano) o la imagen se ha movido.
    busy = changed > count * 0.15;
  } else {
    const thr = Math.max(115, p97 * 0.72);
    for (let k = 0; k < white.length; k++) white[k] = valid[k] && L[k] >= thr && S[k] < 75 ? 1 : 0;
  }

  const frac = (cx: number, cy: number, rad: number) => {
    let on = 0;
    let all = 0;
    const r0 = Math.floor((cy - rad - TRAY.y0) / GRID);
    const r1 = Math.ceil((cy + rad - TRAY.y0) / GRID);
    const c0 = Math.floor((cx - rad - TRAY.x0) / GRID);
    const c1 = Math.ceil((cx + rad - TRAY.x0) / GRID);
    for (let r = Math.max(0, r0); r <= Math.min(rows - 1, r1); r++) {
      for (let c = Math.max(0, c0); c <= Math.min(cols - 1, c1); c++) {
        const x = TRAY.x0 + c * GRID + GRID / 2;
        const y = TRAY.y0 + r * GRID + GRID / 2;
        if ((x - cx) ** 2 + (y - cy) ** 2 > rad * rad) continue;
        all++;
        on += white[r * cols + c];
      }
    }
    return all ? on / all : 0;
  };

  // 2) Agujeros.
  const holes = new Float32Array(91);
  for (let n = 1; n <= 90; n++) {
    const { x, y } = holeXY(n);
    holes[n] = frac(x, y, HOLE_R);
  }
  const pocket = frac(POCKET.x, POCKET.y, 12);

  // 3) Bolas sueltas: manchas blancas del tamaño de una bola lejos de los agujeros ocupados y de la salida.
  const seen = new Uint8Array(cols * rows);
  const stack: number[] = [];
  const loose: Pt[] = [];
  const minCells = (Math.PI * BALL_R * BALL_R * 0.5) / (GRID * GRID);
  for (let k = 0; k < white.length; k++) {
    if (!white[k] || seen[k]) continue;
    let sx = 0;
    let sy = 0;
    let n = 0;
    stack.push(k);
    seen[k] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      const c = p % cols;
      const r = (p - c) / cols;
      sx += c;
      sy += r;
      n++;
      for (const q of [c > 0 ? p - 1 : -1, c < cols - 1 ? p + 1 : -1, r > 0 ? p - cols : -1, r < rows - 1 ? p + cols : -1]) {
        if (q >= 0 && white[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    if (n < minCells || n > minCells * 4.4) continue;
    const pt = { x: TRAY.x0 + (sx / n) * GRID + GRID / 2, y: TRAY.y0 + (sy / n) * GRID + GRID / 2 };
    // ¿Es la bola de un agujero o la de la salida?
    let nearHole = false;
    for (let m = 1; m <= 90 && !nearHole; m++) {
      const hp = holeXY(m);
      if ((hp.x - pt.x) ** 2 + (hp.y - pt.y) ** 2 < (STEP * 0.42) ** 2 && holes[m] > 0.3) nearHole = true;
    }
    if (nearHole) continue;
    if ((POCKET.x - pt.x) ** 2 + (POCKET.y - pt.y) ** 2 < 16 ** 2) continue;
    loose.push(pt);
  }
  return { holes, loose, pocket, busy };
}

/**
 * Suaviza las lecturas entre fotogramas para que no parpadeen:
 * un agujero pasa a "con bola" por encima de 0,5 y a "vacío" por debajo de 0,25.
 */
export class TrayTracker {
  occupied = new Set<number>();
  loose: (Pt & { id: number })[] = [];
  pocket = false;
  private nextId = 1;
  private avg = new Float32Array(91);
  private pocketAvg = 0;
  /** Bolas sueltas candidatas: solo se enseñan si se ven varias veces seguidas. */
  private cand: (Pt & { id: number; seen: number; miss: number })[] = [];

  update(read: TrayRead) {
    if (read.busy) return; // una mano delante: nos quedamos con lo que había
    // Lento a propósito: una bola tiene que verse ~1 segundo para contar (o para dejar de contar).
    const a = 0.2;
    for (let n = 1; n <= 90; n++) {
      this.avg[n] = this.avg[n] * (1 - a) + read.holes[n] * a;
      if (this.avg[n] > 0.6) this.occupied.add(n);
      else if (this.avg[n] < 0.25) this.occupied.delete(n);
    }
    this.pocketAvg = this.pocketAvg * (1 - a) + read.pocket * a;
    if (this.pocketAvg > 0.55) this.pocket = true;
    else if (this.pocketAvg < 0.2) this.pocket = false;

    // Cada bola suelta conserva su identidad si está cerca de donde estaba.
    const used = new Set<number>();
    const next: typeof this.cand = [];
    for (const p of read.loose) {
      let best: (typeof this.cand)[number] | null = null;
      let bestD = (STEP * 1.5) ** 2;
      for (const q of this.cand) {
        const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
        if (d < bestD && !used.has(q.id)) [best, bestD] = [q, d];
      }
      if (best) {
        used.add(best.id);
        next.push({ ...p, id: best.id, seen: best.seen + 1, miss: 0 });
      } else next.push({ ...p, id: this.nextId++, seen: 1, miss: 0 });
    }
    // Las que no se han visto esta vez aguantan un poco (puede ser un parpadeo).
    for (const q of this.cand) if (!used.has(q.id) && q.miss < 3) next.push({ ...q, miss: q.miss + 1 });
    this.cand = next;
    this.loose = next.filter((q) => q.seen >= 5).map(({ x, y, id }) => ({ x, y, id }));
  }
}

/**
 * Busca sola la bandeja roja y sus agujeros (con el bingo vacío) y devuelve
 * dónde están los agujeros 1, 10, 81 y 90 (en fracciones de la imagen),
 * además de cuántos agujeros ha reconocido.
 */
export function findHoles(img: Img): { points: Pt[]; matched: number } | null {
  const { data, width: w, height: ht } = img;
  const N = w * ht;
  const red = new Uint8Array(N);
  for (let k = 0, i = 0; k < N; k++, i += 4) {
    const r = data[i];
    red[k] = r > 45 && r > 1.5 * data[i + 1] && r > 1.25 * data[i + 2] ? 1 : 0;
  }
  // La mancha roja más grande es la bandeja.
  const comp = new Int32Array(N).fill(-1);
  let best = -1;
  let bestN = 0;
  const stack: number[] = [];
  for (let k = 0, id = 0; k < N; k++) {
    if (!red[k] || comp[k] >= 0) continue;
    let n = 0;
    comp[k] = id;
    stack.push(k);
    while (stack.length) {
      const p = stack.pop()!;
      n++;
      const x = p % w;
      if (x > 0 && red[p - 1] && comp[p - 1] < 0) (comp[p - 1] = id), stack.push(p - 1);
      if (x < w - 1 && red[p + 1] && comp[p + 1] < 0) (comp[p + 1] = id), stack.push(p + 1);
      if (p >= w && red[p - w] && comp[p - w] < 0) (comp[p - w] = id), stack.push(p - w);
      if (p < N - w && red[p + w] && comp[p + w] < 0) (comp[p + w] = id), stack.push(p + w);
    }
    if (n > bestN) [best, bestN] = [id, n];
    id++;
  }
  if (bestN < N * 0.01) return null;
  let x0 = w;
  let y0 = ht;
  let x1 = 0;
  let y1 = 0;
  for (let k = 0; k < N; k++) {
    if (comp[k] !== best) continue;
    const x = k % w;
    const y = (k - x) / w;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  // Separación entre agujeros: la bandeja mide unos 11 pasos de ancho y de alto.
  const step = Math.sqrt((x1 - x0) * (y1 - y0)) / 11;
  // Solo agujeros rodeados de bandeja roja (fuera hay mantel, cartones, el cuerpo del bingo…).
  const inTray = (x: number, y: number) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    return xi >= 0 && yi >= 0 && xi < w && yi < ht && comp[yi * w + xi] === best;
  };
  const o = step * 0.38;
  const blobs0 = findHoleBlobs(img, step, { x0, y0, x1, y1 }).filter(
    (b) => [inTray(b.x - o, b.y), inTray(b.x + o, b.y), inTray(b.x, b.y - o), inTray(b.x, b.y + o)].filter(Boolean).length >= 3,
  );
  if (blobs0.length < 30) return null;
  type Blob = Pt & { n: number };
  let blobs: Blob[] = blobs0;
  const nearest = blobs.map((b) => Math.min(...blobs.filter((c) => c !== b).map((c) => Math.hypot(c.x - b.x, c.y - b.y))));
  const sp = [...nearest].sort((a, b) => a - b)[nearest.length >> 1];
  blobs = blobs.filter((b) => blobs.filter((c) => c !== b && Math.hypot(c.x - b.x, c.y - b.y) < sp * 1.7).length >= 2);
  if (blobs.length < 30) return null;

  // Esquinas: 1 arriba a la izquierda, 10 arriba a la derecha, 81 y 90 abajo.
  const pick = (f: (b: Blob) => number) => blobs.reduce((a, b) => (f(b) > f(a) ? b : a));
  const corners = [pick((b) => -b.x - b.y), pick((b) => b.x - b.y), pick((b) => -b.x + b.y), pick((b) => b.x + b.y)];
  const toN = (p: Pt) => ({ x: p.x / w, y: p.y / ht });

  // Afinamos con todos los agujeros que encajen.
  const refine = (H0: H | null) => {
    let H = H0;
    let matched = 0;
    let err = Infinity;
    for (let it = 0; it < 3 && H; it++) {
      const src: Pt[] = [];
      const dst: Pt[] = [];
      const used = new Set<Blob>();
      let e = 0;
      for (let n = 1; n <= 90; n++) {
        const p = applyH(H, holeXY(n).x, holeXY(n).y);
        const px = p.x * w;
        const py = p.y * ht;
        let bb: Blob | null = null;
        let bd = sp * 0.45;
        for (const b of blobs) {
          const d = Math.hypot(b.x - px, b.y - py);
          if (d < bd && !used.has(b)) [bb, bd] = [b, d];
        }
        if (bb) {
          used.add(bb);
          src.push(holeXY(n));
          dst.push(toN(bb));
          e += bd;
        }
      }
      matched = src.length;
      err = matched ? e / matched : Infinity;
      if (matched < 8) return null;
      H = fitHomography(src, dst) ?? H;
    }
    return H ? { H, matched, err } : null;
  };

  // Puede que no se vean los agujeros del borde: probamos si las esquinas
  // encontradas son los agujeros de la esquina o los de al lado.
  const hole = (row: number, col: number) => holeXY(row * 10 + col + 1);
  let winner: { H: H; matched: number; err: number } | null = null;
  for (let combo = 0; combo < 16; combo++) {
    const dl = combo & 1;
    const dr = (combo >> 1) & 1;
    const dt = (combo >> 2) & 1;
    const db = (combo >> 3) & 1;
    const src = [hole(dt, dl), hole(dt, 9 - dr), hole(8 - db, dl), hole(8 - db, 9 - dr)];
    const r = refine(solveHomography(src, corners.map(toN)));
    if (r && (!winner || r.matched > winner.matched || (r.matched === winner.matched && r.err < winner.err))) winner = r;
  }
  if (!winner || winner.matched < 12) return null;
  const { H, matched } = winner;
  return { points: CALIB_HOLES.map((n) => applyH(H!, holeXY(n).x, holeXY(n).y)), matched };
}

/**
 * Agujeros = zonas redondas algo más oscuras que lo que tienen alrededor
 * (en la bandeja de verdad apenas se distinguen, así que comparamos con el entorno).
 * `step` es la distancia aproximada entre agujeros, en píxeles.
 */
export function findHoleBlobs(img: Img, step: number, box?: { x0: number; y0: number; x1: number; y1: number }): (Pt & { n: number })[] {
  const { data, width: w, height: ht } = img;
  const bx0 = box?.x0 ?? 0;
  const by0 = box?.y0 ?? 0;
  const bx1 = box?.x1 ?? w - 1;
  const by1 = box?.y1 ?? ht - 1;
  // Los números pintados y los brillos no cuentan: recortamos lo muy claro al brillo normal de la bandeja.
  const hist = new Uint32Array(256);
  let cnt = 0;
  for (let y = by0; y <= by1; y += 2) for (let x = bx0; x <= bx1; x += 2) hist[lum(data, (y * w + x) * 4)]++, cnt++;
  let clip = 255;
  for (let v = 0, acc = 0; v < 256; v++) if ((acc += hist[v]) >= cnt * 0.7) {
    clip = v;
    break;
  }
  // Imagen integral del brillo.
  const W = w + 1;
  const I = new Float64Array(W * (ht + 1));
  for (let y = 0; y < ht; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += Math.min(clip, lum(data, (y * w + x) * 4));
      I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row;
    }
  }
  const mean = (x: number, y: number, r: number) => {
    const xa = Math.max(0, x - r);
    const ya = Math.max(0, y - r);
    const xb = Math.min(w, x + r + 1);
    const yb = Math.min(ht, y + r + 1);
    return (I[yb * W + xb] - I[ya * W + xb] - I[yb * W + xa] + I[ya * W + xa]) / ((xb - xa) * (yb - ya));
  };
  const hr = step * 0.24; // radio del agujero
  const rs = Math.max(1, Math.round(hr * 0.55));
  const rl = Math.max(3, Math.round(step * 0.5));
  const dark = new Uint8Array(w * ht);
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const m = mean(x, y, rs);
      dark[y * w + x] = m < mean(x, y, rl) * 0.93 && m < 200 ? 1 : 0;
    }
  }
  const area = Math.PI * hr * hr;
  const out: (Pt & { n: number })[] = [];
  const seen = new Uint8Array(w * ht);
  const stack: number[] = [];
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const k0 = y * w + x;
      if (!dark[k0] || seen[k0]) continue;
      let n = 0;
      let sx = 0;
      let sy = 0;
      let ax = x;
      let bx = x;
      let ay = y;
      let byy = y;
      seen[k0] = 1;
      stack.push(k0);
      while (stack.length) {
        const p = stack.pop()!;
        const px = p % w;
        const py = (p - px) / w;
        n++;
        sx += px;
        sy += py;
        if (px < ax) ax = px;
        if (px > bx) bx = px;
        if (py < ay) ay = py;
        if (py > byy) byy = py;
        for (const q of [px > bx0 ? p - 1 : -1, px < bx1 ? p + 1 : -1, py > by0 ? p - w : -1, py < by1 ? p + w : -1]) {
          if (q >= 0 && dark[q] && !seen[q]) (seen[q] = 1), stack.push(q);
        }
      }
      const bw = bx - ax + 1;
      const bh = byy - ay + 1;
      if (n < area * 0.2 || n > area * 3) continue;
      if (Math.max(bw, bh) / Math.min(bw, bh) > 2 || Math.max(bw, bh) > step * 0.85) continue;
      out.push({ x: sx / n + 0.5, y: sy / n + 0.5, n });
    }
  }
  return out;
}
