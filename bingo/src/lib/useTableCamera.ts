import { useEffect, useRef, useState } from 'react';

import { stableReading } from './game';
import { applyH, solveHomography, type H, type Pt } from './homography';
import { preloadBallReader, readBall } from './ocr';
import { CALIB_HOLES, holeXY, POCKET, readTray, TrayTracker } from './tray';

/**
 * La cámara del administrador. Con un solo vídeo hace dos cosas a la vez:
 * - Vigila la bandeja (si está ajustada): qué agujeros tienen bola, bolas
 *   sueltas y si ha llegado una bola a la salida.
 * - Lee números sin parar: de la bola que le enseñes delante y de la que
 *   esté en la salida.
 */

export type Calib = { deviceId?: string; points: Pt[] }; // 4 puntos (agujeros 1, 10, 81, 90) en fracciones de la imagen
export type TrackSnapshot = { occupied: Set<number>; loose: { x: number; y: number; id: number }[]; pocket: boolean };
export type CamDevice = { id: string; label: string };

const CALIB_KEY = 'bingo:calib';
export const loadCalib = (): Calib | null => {
  try {
    return JSON.parse(localStorage.getItem(CALIB_KEY) ?? 'null');
  } catch {
    return null;
  }
};
export const saveCalib = (c: Calib | null) => (c ? localStorage.setItem(CALIB_KEY, JSON.stringify(c)) : localStorage.removeItem(CALIB_KEY));

export const calibH = (c: Calib | null): H | null =>
  c && c.points.length === 4 ? solveHomography(CALIB_HOLES.map((n) => holeXY(n)), c.points) : null;

/** Nombre corto de cada cámara del iPhone. */
export function camName(label: string, i: number) {
  const l = label.toLowerCase();
  if (/ultra|0[.,]5/.test(l)) return '0,5x';
  if (/tele/.test(l)) return 'Zoom';
  if (/triple|dual|doble/.test(l)) return 'Auto';
  if (/front|frontal|delantera/.test(l)) return 'Frontal';
  if (/back|trasera|posterior|wide|angular/.test(l)) return '1x';
  return label || `Cámara ${i + 1}`;
}

type Opts = {
  on: boolean;
  deviceId?: string;
  calib: Calib | null;
  onRead: (n: number) => void;
  onTrack: (t: TrackSnapshot) => void;
};

export function useTableCamera({ on, deviceId, calib, onRead, onTrack }: Opts) {
  const [video] = useState(() => {
    const v = document.createElement('video');
    v.playsInline = true;
    v.muted = true;
    v.setAttribute('playsinline', '');
    return v;
  });
  const [state, setState] = useState<'off' | 'starting' | 'loading' | 'ready' | 'error'>('off');
  const [error, setError] = useState('');
  const [devices, setDevices] = useState<CamDevice[]>([]);
  const [seeing, setSeeing] = useState<{ ball: boolean; n: number | null }>({ ball: false, n: null });
  const cbs = useRef({ onRead, onTrack });
  cbs.current = { onRead, onTrack };
  const hRef = useRef<H | null>(null);
  hRef.current = calibH(calib);
  const tracker = useRef(new TrayTracker());

  useEffect(() => {
    if (!on) {
      setState('off');
      return;
    }
    let stream: MediaStream | null = null;
    let stop = false;
    setState('starting');

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
            : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (stop) return;
        video.srcObject = stream;
        await video.play();
        const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        setDevices(list.map((d) => ({ id: d.deviceId, label: d.label })));
        setState('loading');
        await preloadBallReader();
        if (stop) return;
        setState('ready');
        trackLoop();
        readLoop();
      } catch (e) {
        console.error(e);
        if (stop) return;
        setState('error');
        setError(
          e instanceof DOMException && e.name === 'NotAllowedError'
            ? 'Has denegado la cámara. Actívala en Ajustes › Safari › Cámara.'
            : 'No se ha podido abrir la cámara.',
        );
      }
    })();

    // Vigilar la bandeja ~10 veces por segundo.
    const canvas = document.createElement('canvas');
    function trackLoop() {
      if (stop) return;
      const h = hRef.current;
      if (h && video.videoWidth) {
        const W = 480;
        canvas.width = W;
        canvas.height = Math.round((W * video.videoHeight) / video.videoWidth);
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const t = tracker.current;
        t.update(readTray(img, h));
        cbs.current.onTrack({ occupied: new Set(t.occupied), loose: t.loose, pocket: t.pocket });
      }
      setTimeout(trackLoop, 100);
    }

    // Leer números sin pausa: la bola que le enseñas y la que está en la salida.
    async function readLoop() {
      const center: (number | null)[] = [];
      const pocket: (number | null)[] = [];
      while (!stop) {
        const r = await readBall(video).catch(() => ({ ball: false, n: null }));
        setSeeing(r);
        center.push(r.n);
        if (center.length > 3) center.shift();
        const a = stableReading(center, 2, 2);
        if (a !== null) cbs.current.onRead(a);

        const h = hRef.current;
        if (h && tracker.current.pocket && video.videoWidth) {
          // Recorte de la salida a resolución completa (la bola se ve pequeña con 0,5x).
          const c = applyH(h, POCKET.x, POCKET.y);
          const e = applyH(h, POCKET.x + 22, POCKET.y);
          const side = Math.max(0.03, Math.abs(e.x - c.x) * 2.2);
          const pr = await readBall(video, { cx: c.x, cy: c.y, side }).catch(() => ({ ball: false, n: null }));
          pocket.push(pr.n);
          if (pocket.length > 3) pocket.shift();
          const b = stableReading(pocket, 2, 2);
          if (b !== null) cbs.current.onRead(b);
        }
        await new Promise((r) => setTimeout(r, 15));
      }
    }

    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    };
  }, [on, deviceId, video]);

  return { video, state, error, devices, seeing };
}
