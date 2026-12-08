import { applyH, type H, type Pt } from './homography';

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
};

/**
 * `h` lleva coordenadas del dibujo a coordenadas normalizadas de la imagen (0-1).
 * `img` es un fotograma de la cámara.
 */
export function readTray(img: { data: Uint8ClampedArray; width: number; height: number }, h: H): TrayRead {
  const { data, width: w, height: ht } = img;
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
  const thr = Math.max(115, p97 * 0.72);
  const white = new Uint8Array(cols * rows);
  for (let k = 0; k < white.length; k++) white[k] = valid[k] && L[k] >= thr && S[k] < 75 ? 1 : 0;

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
  const minCells = (Math.PI * BALL_R * BALL_R * 0.35) / (GRID * GRID);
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
    if (n < minCells || n > minCells * 8) continue;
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
  return { holes, loose, pocket };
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

  update(read: TrayRead) {
    const a = 0.5;
    for (let n = 1; n <= 90; n++) {
      this.avg[n] = this.avg[n] * (1 - a) + read.holes[n] * a;
      if (this.avg[n] > 0.5) this.occupied.add(n);
      else if (this.avg[n] < 0.25) this.occupied.delete(n);
    }
    this.pocketAvg = this.pocketAvg * (1 - a) + read.pocket * a;
    if (this.pocketAvg > 0.45) this.pocket = true;
    else if (this.pocketAvg < 0.2) this.pocket = false;

    // Cada bola suelta conserva su identidad si está cerca de donde estaba.
    const prev = this.loose;
    const used = new Set<number>();
    this.loose = read.loose.map((p) => {
      let best: (Pt & { id: number }) | null = null;
      let bestD = (STEP * 1.5) ** 2;
      for (const q of prev) {
        const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
        if (d < bestD && !used.has(q.id)) [best, bestD] = [q, d];
      }
      const id = best ? best.id : this.nextId++;
      used.add(id);
      return { ...p, id };
    });
  }
}
