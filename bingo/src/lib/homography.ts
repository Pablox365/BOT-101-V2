/**
 * Correspondencia entre el dibujo del bingo y la imagen de la cámara.
 * Con 4 puntos conocidos (los agujeros 1, 10, 81 y 90) calcula dónde cae
 * cualquier otro punto, aunque la cámara mire inclinada (homografía).
 */

export type Pt = { x: number; y: number };
export type H = number[]; // 9 valores, fila a fila

/** Homografía que lleva `src[i]` a `dst[i]` (4 puntos). */
export function solveHomography(src: Pt[], dst: Pt[]): H | null {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 1] : null;
}

/** Homografía por mínimos cuadrados con muchos puntos (más precisa que con 4). */
export function fitHomography(src: Pt[], dst: Pt[]): H | null {
  if (src.length < 4) return null;
  const K = 400; // escala para que los números no se disparen
  const N = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const r = new Array(8).fill(0);
  const add = (row: number[], v: number) => {
    for (let i = 0; i < 8; i++) {
      r[i] += row[i] * v;
      for (let j = 0; j < 8; j++) N[i][j] += row[i] * row[j];
    }
  };
  src.forEach((p, i) => {
    const x = p.x / K;
    const y = p.y / K;
    const { x: u, y: v } = dst[i];
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  });
  const h = solve(N, r);
  if (!h) return null;
  return [h[0] / K, h[1] / K, h[2], h[3] / K, h[4] / K, h[5], h[6] / K, h[7] / K, 1];
}

export function applyH(h: H, x: number, y: number): Pt {
  const w = h[6] * x + h[7] * y + h[8];
  return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w };
}

export function invertH(h: H): H | null {
  const [a, b, c, d, e, f, g, i2, j] = h;
  const A = e * j - f * i2;
  const B = -(d * j - f * g);
  const C = d * i2 - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const inv = [A, -(b * j - c * i2), b * f - c * e, B, a * j - c * g, -(a * f - c * d), C, -(a * i2 - b * g), a * e - b * d];
  return inv.map((v) => v / det);
}

/** Gauss con pivote parcial. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}
