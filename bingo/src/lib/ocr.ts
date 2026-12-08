import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';

import { isolateDigits } from './digits';
import { isValidBall, numbersToRows, type OcrNumber } from './game';

// Reconocimiento de números con Tesseract (se ejecuta en el propio móvil; la
// primera vez descarga unos pocos MB).

let ballWorker: Promise<Worker> | null = null;
let cardWorker: Promise<Worker> | null = null;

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

/**
 * Lee el número de la bola que está en el centro del vídeo (dentro del círculo guía).
 * Devuelve null si no está seguro.
 */
export async function readBall(video: HTMLVideoElement, guide = 0.5): Promise<number | null> {
  if (!ballCanvas || !video.videoWidth) return null;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const side = Math.min(vw, vh) * guide;
  const SIZE = 260;
  ballCanvas.width = SIZE;
  ballCanvas.height = SIZE;
  const ctx = ballCanvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(video, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, SIZE, SIZE);
  const w = await preloadBallReader();

  for (const invert of [false, true]) {
    if (invert) ctx.drawImage(video, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, SIZE, SIZE);
    enhance(ctx, SIZE, SIZE, invert);
    const { data } = await w.recognize(ballCanvas);
    const text = data.text.replace(/\D/g, '');
    if (text.length >= 1 && text.length <= 2 && data.confidence >= 55) {
      const n = Number(text);
      if (isValidBall(n)) return n;
    }
  }
  return null;
}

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

/** Lee los 15 números de la foto de un cartón y los coloca en 3 filas. */
export async function readCard(file: Blob, rotate = 0, onProgress?: (p: number) => void): Promise<number[][]> {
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
