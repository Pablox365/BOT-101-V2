import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';

import { findBoxes, isolateBall, likelyRotations, rotatePoint, type Box } from './boxes';
import { isolateDigits } from './digits';
import { isValidBall, numbersToRows, type OcrNumber } from './game';

// Reconocimiento de números con Tesseract (se ejecuta en el propio móvil; la
// primera vez descarga unos pocos MB).

let ballWorker: Promise<Worker> | null = null;
let cardWorker: Promise<Worker> | null = null;
let boxWorker: Promise<Worker> | null = null;

function digitsWorker(psm: PSM, onlyDigits: boolean): Promise<Worker> {
  return createWorker('eng', OEM.LSTM_ONLY).then(async (w) => {
    await w.setParameters({ tessedit_pageseg_mode: psm, ...(onlyDigits ? { tessedit_char_whitelist: '0123456789' } : {}) });
    return w;
  });
}

export function preloadBallReader() {
  ballWorker ??= digitsWorker(PSM.SINGLE_BLOCK, true);
  return ballWorker;
}

function getBoxWorker() {
  boxWorker ??= digitsWorker(PSM.SINGLE_LINE, true);
  return boxWorker;
}

function getCardWorker() {
  // Sin limitar a dígitos: así no junta números de casillas vecinas ("7288").
  cardWorker ??= digitsWorker(PSM.SPARSE_TEXT, false);
  return cardWorker;
}

/** Pasa a gris y estira el contraste; con `invert` deja el texto oscuro sobre claro. */
function enhance(ctx: CanvasRenderingContext2D, w: number, h: number, invert = false) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  let min = 255;
  let max = 0;
  const g = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    g[j] = v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const range = Math.max(1, max - min);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    let v = ((g[j] - min) * 255) / range;
    if (invert) v = 255 - v;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
}

const ballCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;

export type BallRead = { ball: boolean; n: number | null };

/** Zona a leer, en fracciones de la imagen (`side`, del ancho). */
export type Crop = { cx: number; cy: number; side: number };

/**
 * Lee el número de la bola que hay en el centro del vídeo (dentro del círculo).
 * Solo lee si ve una bola blanca: así no le lían los números impresos en la
 * bandeja. `ball` dice si hay una bola delante; `n`, el número si está seguro.
 * Con `crop` lee otra zona (p. ej. la salida de las bolas).
 */
export async function readBall(video: HTMLVideoElement, crop?: Crop): Promise<BallRead> {
  if (!ballCanvas || !video.videoWidth) return { ball: false, n: null };
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  // Por defecto, el círculo del centro (60% del lado corto).
  const side = crop ? crop.side * vw : Math.min(vw, vh) * 0.6;
  const cx = crop ? crop.cx * vw : vw / 2;
  const cy = crop ? crop.cy * vh : vh / 2;
  const SIZE = 200;
  ballCanvas.width = SIZE;
  ballCanvas.height = SIZE;
  const ctx = ballCanvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(video, cx - side / 2, cy - side / 2, side, side, 0, 0, SIZE, SIZE);
  const img = ctx.getImageData(0, 0, SIZE, SIZE);
  const box = isolateBall(img.data, SIZE);
  if (!box) return { ball: false, n: null };
  ctx.putImageData(img, 0, 0);

  // Recortamos la bola con un margen blanco y leemos.
  const out = ballOut;
  const bw = box.x1 - box.x0 + 1;
  const bh = box.y1 - box.y0 + 1;
  const scale = 140 / Math.max(bw, bh);
  out.width = Math.round(bw * scale) + 32;
  out.height = Math.round(bh * scale) + 32;
  const octx = out.getContext('2d', { willReadFrequently: true })!;
  octx.fillStyle = '#fff';
  octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(ballCanvas, box.x0, box.y0, bw, bh, 16, 16, bw * scale, bh * scale);

  const w = await preloadBallReader();
  const { data } = await w.recognize(out);
  const text = data.text.replace(/\D/g, '');
  const n = Number(text);
  if (text.length >= 1 && text.length <= 2 && data.confidence >= 70 && isValidBall(n)) return { ball: true, n };
  return { ball: true, n: null };
}

const ballOut = typeof document !== 'undefined' ? document.createElement('canvas') : (null as unknown as HTMLCanvasElement);

export async function loadImage(file: Blob, rotate = 0): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const MAX = 1800;
  const scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const swap = rotate % 180 !== 0;
  const c = document.createElement('canvas');
  c.width = swap ? h : w;
  c.height = swap ? w : h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  bmp.close();
  return c;
}

/**
 * Lee los 15 números de la foto de un cartón y los coloca en 3 filas.
 * Primero busca las casillas blancas y lee cada una por separado (así no le
 * lía el resto del texto del cartón); si no las encuentra, lee la foto entera.
 * `rotate`: giro que ha elegido la persona; si es null, lo averigua solo.
 */
export async function readCard(file: Blob, rotate: number | null = null, onProgress?: (p: number) => void): Promise<number[][]> {
  let fromBoxes: number[][] = [[], [], []];
  let guess = rotate ?? 0;
  try {
    const canvas = await loadImage(file, 0);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const boxes = findBoxes(img.data, canvas.width, canvas.height);
    onProgress?.(0.1);
    if (boxes.length >= 8) {
      const rots = rotate !== null ? [rotate] : likelyRotations(boxes);
      guess = rots[0];
      fromBoxes = await readBoxes(canvas, boxes, rots, onProgress);
    }
  } catch (e) {
    console.warn('casillas', e);
  }
  const count = (r: number[][]) => r.flat().length;
  if (count(fromBoxes) >= 13) return fromBoxes;
  const sparse = await readCardSparse(file, guess, onProgress);
  return count(sparse) > count(fromBoxes) ? sparse : fromBoxes;
}

/** Recorta una casilla, la pone derecha y la deja lista para leer. */
function boxCanvas(src: HTMLCanvasElement, b: Box, rot: number, outH = 80): HTMLCanvasElement {
  const inset = 0.1;
  const bw = b.x1 - b.x0 + 1;
  const bh = b.y1 - b.y0 + 1;
  const sx = b.x0 + bw * inset;
  const sy = b.y0 + bh * inset;
  const sw = bw * (1 - 2 * inset);
  const sh = bh * (1 - 2 * inset);
  const swap = rot % 180 !== 0;
  const scale = outH / (swap ? sw : sh);
  const pad = 16;
  const c = document.createElement('canvas');
  c.width = Math.round((swap ? sh : sw) * scale) + pad * 2;
  c.height = outH + pad * 2;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(src, sx, sy, sw, sh, (-sw * scale) / 2, (-sh * scale) / 2, sw * scale, sh * scale);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  enhance(ctx, c.width, c.height);
  return c;
}

async function readOneBox(w: Worker, src: HTMLCanvasElement, b: Box, rot: number, sizes = [80]) {
  let best: { n: number | null; conf: number } = { n: null, conf: 0 };
  for (const size of sizes) {
    const { data } = await w.recognize(boxCanvas(src, b, rot, size));
    const text = data.text.replace(/\D/g, '');
    const n = Number(text);
    if (text.length >= 1 && text.length <= 2 && isValidBall(n) && data.confidence > best.conf) best = { n, conf: data.confidence };
    // Si está muy seguro, no hace falta otra lectura.
    if (best.conf >= 90) break;
  }
  return best;
}

async function readBoxes(src: HTMLCanvasElement, boxes: Box[], rots: number[], onProgress?: (p: number) => void) {
  const w = await getBoxWorker();
  // Elegimos el giro probando unas pocas casillas.
  let rot = rots[0];
  if (rots.length > 1) {
    const sample = boxes.slice(0, 4);
    let bestScore = -1;
    for (const r of rots) {
      let score = 0;
      for (const b of sample) score += (await readOneBox(w, src, b, r)).conf;
      if (score > bestScore) [bestScore, rot] = [score, r];
      if (score > sample.length * 80) break;
    }
  }
  onProgress?.(0.35);
  const found: OcrNumber[] = [];
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const { n, conf } = await readOneBox(w, src, b, rot, [80, 48, 112]);
    if (n !== null && conf >= 40) {
      const p = rotatePoint(b.cx, b.cy, rot);
      found.push({ value: n, x: p.x, y: p.y, h: Math.min(b.x1 - b.x0, b.y1 - b.y0) * 0.5 });
    }
    onProgress?.(0.35 + (0.6 * (i + 1)) / boxes.length);
  }
  return numbersToRows(found);
}

/** Plan B: limpia toda la foto y busca números sueltos. */
async function readCardSparse(file: Blob, rotate: number, onProgress?: (p: number) => void): Promise<number[][]> {
  const canvas = await loadImage(file, rotate);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const { width: cw, height: ch } = canvas;
  const img = ctx.getImageData(0, 0, cw, ch);
  const gray = new Uint8ClampedArray(cw * ch);
  for (let i = 0, j = 0; j < gray.length; i += 4, j++) gray[j] = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
  onProgress?.(0.1);
  // Dejamos solo los números: sin cuadrícula, colores ni letras pequeñas.
  const clean = isolateDigits(gray, cw, ch);
  for (let i = 0, j = 0; j < clean.length; i += 4, j++) img.data[i] = img.data[i + 1] = img.data[i + 2] = clean[j];
  ctx.putImageData(img, 0, 0);
  onProgress?.(0.2);
  const w = await getCardWorker();
  onProgress?.(0.4);
  const { data } = await w.recognize(canvas, {}, { blocks: true, text: true });
  onProgress?.(0.95);

  const found: OcrNumber[] = [];
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        for (const word of line.words) {
          if (word.confidence < 40 || !/^\d+$/.test(word.text)) continue;
          const text = word.text;
          const { x0, x1, y0, y1 } = word.bbox;
          const h = y1 - y0;
          const y = (y0 + y1) / 2;
          if (text.length <= 2) {
            found.push({ value: Number(text), x: (x0 + x1) / 2, y, h });
          } else if (text.length === 4) {
            // Dos números pegados ("2347"): los separamos.
            const mid = (x0 + x1) / 2;
            found.push({ value: Number(text.slice(0, 2)), x: (x0 + mid) / 2, y, h });
            found.push({ value: Number(text.slice(2)), x: (mid + x1) / 2, y, h });
          }
        }
      }
    }
  }
  onProgress?.(1);
  return numbersToRows(found);
}
