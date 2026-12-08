import { useEffect, useRef, useState } from 'react';

import { stableReading } from './game';
import { applyH, solveHomography, type H, type Pt } from './homography';
import { preloadBallReader, readBall } from './ocr';
import { CALIB_HOLES, findHoles, holeXY, lum, POCKET, readTray, TrayTracker, type EmptyRef } from './tray';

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

const EMPTY_KEY = 'bingo:empty';
function loadEmpty(): EmptyRef | null {
  try {
    const j = JSON.parse(localStorage.getItem(EMPTY_KEY) ?? 'null');
    if (!j) return null;
    const bin = atob(j.L);
    const L = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) L[i] = bin.charCodeAt(i);
    return { w: j.w, h: j.h, L };
  } catch {
    return null;
  }
}
function saveEmpty(r: EmptyRef | null) {
  try {
    if (!r) return localStorage.removeItem(EMPTY_KEY);
    let bin = '';
    for (let i = 0; i < r.L.length; i += 8192) bin += String.fromCharCode(...r.L.subarray(i, i + 8192));
    localStorage.setItem(EMPTY_KEY, JSON.stringify({ w: r.w, h: r.h, L: btoa(bin) }));
  } catch {
    /* sin sitio: se quedará solo en memoria */
  }
}

/** ¿Está el bingo escaneado? (con la cámara que haya ahora) */
export const hasSetup = () => !!loadCalib() && !!localStorage.getItem(EMPTY_KEY);

export type ScanResult = { points: Pt[] | null; matched: number };

const TRACK_W = 480;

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
  const emptyRef = useRef<EmptyRef | null>(loadEmpty());
  const [hasEmpty, setHasEmpty] = useState(!!emptyRef.current);

  /**
   * Escanea el bingo vacío: guarda cómo se ve sin bolas (para no confundir
   * números pintados ni brillos con bolas) y busca solo los agujeros.
   */
  const scanEmpty = async (): Promise<ScanResult> => {
    if (!video.videoWidth) return { points: null, matched: 0 };
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const w = TRACK_W;
    const h = Math.round((w * video.videoHeight) / video.videoWidth);
    c.width = w;
    c.height = h;
    const acc = new Float32Array(w * h);
    // Dejamos que el iPhone ajuste la luz antes de hacer la foto.
    await new Promise((r) => setTimeout(r, 700));
    const FR = 10;
    for (let f = 0; f < FR; f++) {
      ctx.drawImage(video, 0, 0, w, h);
      const d = ctx.getImageData(0, 0, w, h).data;
      for (let k = 0; k < acc.length; k++) acc[k] += lum(d, k * 4);
      await new Promise((r) => setTimeout(r, 90));
    }
    const L = new Uint8Array(acc.length);
    for (let k = 0; k < acc.length; k++) L[k] = Math.round(acc[k] / FR);
    emptyRef.current = { w, h, L };
    saveEmpty(emptyRef.current);
    setHasEmpty(true);
    tracker.current = new TrayTracker();
    // Agujeros, con más resolución.
    const W2 = Math.min(1280, video.videoWidth);
    c.width = W2;
    c.height = Math.round((W2 * video.videoHeight) / video.videoWidth);
    ctx.drawImage(video, 0, 0, c.width, c.height);
    const found = findHoles(ctx.getImageData(0, 0, c.width, c.height));
    return found ? { points: found.points, matched: found.matched } : { points: null, matched: 0 };
  };

  useEffect(() => {
    if (!on) {
      setState('off');
      return;
    }
    let stream: MediaStream | null = null;
    let stop = false;
    let loops = false;
    setState('starting');
    // El vídeo siempre colgado de la página (aunque no se vea), si no Safari deja de darle imágenes.
    if (!video.isConnected) parkVideo(video);
    const onPause = () => !stop && video.play().catch(() => {});
    video.addEventListener('pause', onPause);

    const restart = () => {
      stream?.getTracks().forEach((t) => t.stop());
      start();
    };
    // Si la imagen se queda congelada, la despertamos (y si no, reabrimos la cámara).
    let lastT = -1;
    let stuck = 0;
    function watchdog() {
      if (stop) return;
      if (document.visibilityState === 'visible' && video.srcObject) {
        if (video.currentTime === lastT || video.paused) {
          stuck++;
          void video.play().catch(() => {});
          if (stuck >= 3) {
            stuck = 0;
            restart();
          }
        } else stuck = 0;
        lastT = video.currentTime;
      }
      setTimeout(watchdog, 1000);
    }
    const onVis = () => document.visibilityState === 'visible' && !stop && video.play().catch(() => {});
    document.addEventListener('visibilitychange', onVis);

    const start = () => (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
            : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (stop) return;
        video.srcObject = stream;
        // El iPhone pausa el vídeo si lo cambiamos de sitio o se va la pantalla: lo reanudamos.
        stream.getVideoTracks()[0]?.addEventListener('ended', () => !stop && restart());
        await video.play().catch(() => {});
        const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        setDevices(list.map((d) => ({ id: d.deviceId, label: d.label })));
        setState('loading');
        await preloadBallReader();
        if (stop) return;
        setState('ready');
        if (!loops) {
          loops = true;
          trackLoop();
          readLoop();
          watchdog();
        }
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
    start();

    // Vigilar la bandeja ~10 veces por segundo.
    const canvas = document.createElement('canvas');
    function trackLoop() {
      if (stop) return;
      const h = hRef.current;
      if (h && emptyRef.current && video.videoWidth && !video.paused) {
        const W = TRACK_W;
        canvas.width = W;
        canvas.height = Math.round((W * video.videoHeight) / video.videoWidth);
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const ref = emptyRef.current;
        const t = tracker.current;
        t.update(readTray(img, h, ref));
        // La luz cambia poco a poco: la foto del vacío se adapta donde no hay cambios grandes (no en las bolas).
        if (ref.w === img.width && ref.h === img.height) {
          const d = img.data;
          const R = ref.L;
          for (let k = 0; k < R.length; k++) {
            const diff = lum(d, k * 4) - R[k];
            if (diff > 2 && diff < 20) R[k]++;
            else if (diff < -2 && diff > -20) R[k]--;
          }
        }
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
        const a = stableReading(center, 3, 3); // el mismo número 3 veces seguidas
        if (a !== null) center.length = 0;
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
          const b = stableReading(pocket, 3, 3);
          if (b !== null) pocket.length = 0;
          if (b !== null) cbs.current.onRead(b);
        }
        // Un respiro para que la imagen y la pantalla vayan fluidas.
        await new Promise((r) => setTimeout(r, document.visibilityState === 'visible' ? 40 : 500));
      }
    }

    return () => {
      stop = true;
      video.removeEventListener('pause', onPause);
      document.removeEventListener('visibilitychange', onVis);
      stream?.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    };
  }, [on, deviceId, video]);

  return { video, state, error, devices, seeing, hasEmpty, scanEmpty };
}

/** Sitio escondido para el vídeo cuando no se está mostrando. */
export function parkVideo(v: HTMLVideoElement) {
  let lot = document.getElementById('video-park');
  if (!lot) {
    lot = document.createElement('div');
    lot.id = 'video-park';
    lot.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;overflow:hidden;z-index:-1';
    document.body.appendChild(lot);
  }
  lot.appendChild(v);
  void v.play().catch(() => {});
}
