/**
 * Busca en la foto las casillas blancas de un cartón (donde van los números),
 * ignorando el resto: título, serie, publicidad, el mantel...
 *
 * Sirve para cartones con los números en casillas blancas sobre color (como
 * los "Bingo lotto" naranjas) y para los de cuadrícula con las casillas vacías
 * coloreadas.
 */

export type Box = { x0: number; y0: number; x1: number; y1: number; cx: number; cy: number };

export function findBoxes(rgba: Uint8ClampedArray, w: number, h: number): Box[] {
  // 1) Píxeles blancos: muy claros y sin color.
  const L = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0, j = 0; j < w * h; i += 4, j++) {
    const v = Math.round(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
    L[j] = v;
    hist[v]++;
  }
  // El 3% más claro de la foto marca lo que es "blanco" con esta luz.
  let acc = 0;
  let p97 = 255;
  for (let v = 255; v >= 0; v--) {
    acc += hist[v];
    if (acc > w * h * 0.03) {
      p97 = v;
      break;
    }
  }
  const thr = Math.max(110, p97 * 0.8);
  const white = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < w * h; i += 4, j++) {
    const mx = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]);
    const mn = Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
    white[j] = L[j] >= thr && mx - mn < 60 ? 1 : 0;
  }

  // 2) Zonas blancas conectadas.
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const comps: (Box & { n: number })[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!white[s] || seen[s]) continue;
    let sp = 0;
    stack[sp++] = s;
    seen[s] = 1;
    let x0 = w, y0 = h, x1 = 0, y1 = 0, n = 0;
    while (sp) {
      const p = stack[--sp];
      const x = p % w;
      const y = (p - x) / w;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && white[p - 1] && !seen[p - 1]) (seen[p - 1] = 1), (stack[sp++] = p - 1);
      if (x < w - 1 && white[p + 1] && !seen[p + 1]) (seen[p + 1] = 1), (stack[sp++] = p + 1);
      if (y > 0 && white[p - w] && !seen[p - w]) (seen[p - w] = 1), (stack[sp++] = p - w);
      if (y < h - 1 && white[p + w] && !seen[p + w]) (seen[p + w] = 1), (stack[sp++] = p + w);
    }
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    // Casilla: tamaño razonable, rellena (el número es un hueco pequeño), casi cuadrada.
    if (bw * bh < w * h * 0.0006 || bw * bh > w * h * 0.05) continue;
    if (n / (bw * bh) < 0.6) continue;
    if (bw / bh < 0.45 || bw / bh > 2.2) continue;
    comps.push({ x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, n });
  }

  // 3) Todas las casillas de un cartón miden lo mismo: nos quedamos con el tamaño que más se repite.
  const area = (b: Box) => (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1);
  let best: (Box & { n: number })[] = [];
  for (const c of comps) {
    const a = area(c);
    const group = comps.filter((o) => {
      const r = area(o) / a;
      return r > 0.7 && r < 1.4;
    });
    if (group.length > best.length) best = group;
  }
  return best;
}

/**
 * ¿Las casillas forman 3 filas (cartón derecho) o 3 columnas (cartón girado)?
 * Devuelve los giros a probar, el más probable primero.
 */
export function likelyRotations(boxes: Box[]): number[] {
  if (boxes.length < 4) return [0, 90, 270, 180];
  const size = Math.sqrt(boxes.reduce((a, b) => a + (b.x1 - b.x0) * (b.y1 - b.y0), 0) / boxes.length);
  const groups = (vals: number[]) => {
    const s = [...vals].sort((a, b) => a - b);
    let g = 1;
    for (let i = 1; i < s.length; i++) if (s[i] - s[i - 1] > size * 0.5) g++;
    return g;
  };
  const rowsY = groups(boxes.map((b) => b.cy));
  const rowsX = groups(boxes.map((b) => b.cx));
  return Math.abs(rowsY - 3) <= Math.abs(rowsX - 3) ? [0, 180, 90, 270] : [90, 270, 0, 180];
}

/** Coordenadas de un punto tras girar la foto `deg` grados (como hace el canvas). */
export function rotatePoint(x: number, y: number, deg: number): { x: number; y: number } {
  switch (((deg % 360) + 360) % 360) {
    case 90:
      return { x: -y, y: x };
    case 180:
      return { x: -x, y: -y };
    case 270:
      return { x: y, y: -x };
    default:
      return { x, y };
  }
}

/**
 * Busca una bola blanca en el recorte del centro de la cámara y deja solo lo
 * que hay pintado dentro de ella (su número). Todo lo de fuera —la bandeja
 * roja con sus números impresos, la mesa...— se pinta de blanco.
 *
 * Devuelve el recuadro de la bola, o null si no hay una bola delante.
 * Modifica `rgba` en el sitio.
 */
export function isolateBall(rgba: Uint8ClampedArray, size: number): { x0: number; y0: number; x1: number; y1: number } | null {
  const n = size * size;
  const L = new Uint8Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    L[j] = Math.round(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
    hist[L[j]]++;
  }
  let acc = 0;
  let p95 = 255;
  for (let v = 255; v >= 0; v--) {
    acc += hist[v];
    if (acc > n * 0.05) {
      p95 = v;
      break;
    }
  }
  const thr = Math.max(100, p95 * 0.72);
  const white = new Uint8Array(n);
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    const mx = Math.max(rgba[i], rgba[i + 1], rgba[i + 2]);
    const mn = Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
    white[j] = L[j] >= thr && mx - mn < 70 ? 1 : 0;
  }

  // La zona blanca más grande.
  const label = new Int32Array(n);
  const stack = new Int32Array(n);
  let bestId = 0;
  let bestArea = 0;
  let id = 0;
  for (let s = 0; s < n; s++) {
    if (!white[s] || label[s]) continue;
    id++;
    let sp = 0;
    let area = 0;
    stack[sp++] = s;
    label[s] = id;
    while (sp) {
      const p = stack[--sp];
      area++;
      const x = p % size;
      if (x > 0 && white[p - 1] && !label[p - 1]) (label[p - 1] = id), (stack[sp++] = p - 1);
      if (x < size - 1 && white[p + 1] && !label[p + 1]) (label[p + 1] = id), (stack[sp++] = p + 1);
      if (p >= size && white[p - size] && !label[p - size]) (label[p - size] = id), (stack[sp++] = p - size);
      if (p < n - size && white[p + size] && !label[p + size]) (label[p + size] = id), (stack[sp++] = p + size);
    }
    if (area > bestArea) [bestArea, bestId] = [area, id];
  }
  // Una bola delante ocupa buena parte del círculo; los números de la bandeja son trocitos pequeños.
  if (bestArea < n * 0.07) return null;

  let x0 = size, y0 = size, x1 = 0, y1 = 0;
  for (let p = 0; p < n; p++) {
    if (label[p] !== bestId) continue;
    const x = p % size;
    const y = (p - x) / size;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  if (bw / bh < 0.5 || bw / bh > 2) return null;

  // Fondo = todo lo que no es la bola y se alcanza desde el borde sin cruzarla.
  // Lo que queda encerrado dentro de la bola (su número) se conserva.
  const bg = new Uint8Array(n);
  let sp = 0;
  const push = (p: number) => {
    if (!bg[p] && label[p] !== bestId) {
      bg[p] = 1;
      stack[sp++] = p;
    }
  };
  for (let x = 0; x < size; x++) push(x), push(n - size + x);
  for (let y = 0; y < size; y++) push(y * size), push(y * size + size - 1);
  while (sp) {
    const p = stack[--sp];
    const x = p % size;
    if (x > 0) push(p - 1);
    if (x < size - 1) push(p + 1);
    if (p >= size) push(p - size);
    if (p < n - size) push(p + size);
  }
  let ink = 0;
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    if (bg[j] || label[j] === bestId) {
      rgba[i] = rgba[i + 1] = rgba[i + 2] = 255;
    } else {
      const v = L[j] < thr * 0.8 ? 0 : 255;
      rgba[i] = rgba[i + 1] = rgba[i + 2] = v;
      if (!v) ink++;
    }
  }
  // Sin nada pintado dentro: es una bola de espaldas, o una pared.
  if (ink < n * 0.004) return null;
  return { x0, y0, x1, y1 };
}
