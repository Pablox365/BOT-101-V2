import { useEffect, useRef, useState } from 'react';

import { applyH } from '../lib/homography';
import { CALIB_HOLES, holeXY, POCKET } from '../lib/tray';
import { calibH, camName, type CamDevice, type Calib, type TrackSnapshot } from '../lib/useTableCamera';

/** Coloca el <video> de la cámara (que es siempre el mismo) dentro de este hueco. */
function VideoHost({ video, className }: { video: HTMLVideoElement; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    el.appendChild(video);
    void video.play().catch(() => {});
    return () => {
      if (video.parentElement === el) el.removeChild(video);
    };
  }, [video]);
  return <div ref={host} className={className} />;
}

/** Miniatura en la esquina. */
export function CamMini({
  video,
  label,
  ball,
  onTap,
}: {
  video: HTMLVideoElement;
  label: string;
  ball: boolean;
  onTap: () => void;
}) {
  return (
    <button type="button" className={`cammini${ball ? ' cammini--ball' : ''}`} onClick={onTap} aria-label="Ajustar cámara">
      <VideoHost video={video} className="cammini__video" />
      <span className="cammini__label">{label}</span>
    </button>
  );
}

const DEFAULT_POINTS = [
  { x: 0.25, y: 0.35 },
  { x: 0.75, y: 0.35 },
  { x: 0.22, y: 0.8 },
  { x: 0.78, y: 0.8 },
];

/**
 * Ajuste: elegir la cámara (0,5x…) y arrastrar 4 marcas a los agujeros
 * 1, 10, 81 y 90. Encima se dibujan todos los agujeros calculados para ver
 * que coinciden, y en blanco los que tienen bola.
 */
export function CalibrateSheet({
  video,
  devices,
  deviceId,
  onDevice,
  calib,
  track,
  onSave,
  onClose,
}: {
  video: HTMLVideoElement;
  devices: CamDevice[];
  deviceId?: string;
  onDevice: (id: string) => void;
  calib: Calib | null;
  track: TrackSnapshot | null;
  onSave: (c: Calib | null) => void;
  onClose: () => void;
}) {
  const [points, setPoints] = useState(calib?.points ?? DEFAULT_POINTS);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const h = calibH({ points });
  const [ratio, setRatio] = useState(16 / 9);

  useEffect(() => {
    const upd = () => video.videoWidth && setRatio(video.videoWidth / video.videoHeight);
    upd();
    video.addEventListener('loadedmetadata', upd);
    return () => video.removeEventListener('loadedmetadata', upd);
  }, [video]);

  // Mientras se ajusta, el seguimiento usa los puntos que se están moviendo.
  useEffect(() => {
    const t = setTimeout(() => onSave({ deviceId, points }), 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points]);

  const move = (e: React.PointerEvent) => {
    if (drag.current === null || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    setPoints((p) => p.map((q, i) => (i === drag.current ? { x, y } : q)));
  };

  const backCams = devices.filter((d) => !/front|frontal|delantera/i.test(d.label));

  return (
    <div className="calib">
      <div className="calib__top">
        <button type="button" className="chip" onClick={onClose}>
          Cerrar
        </button>
        <b>Ajustar cámara</b>
        <button type="button" className="chip chip--primary" onClick={onClose}>
          Listo
        </button>
      </div>

      {backCams.length > 1 && (
        <div className="segmented calib__cams">
          {backCams.map((d, i) => (
            <button key={d.id} type="button" className={d.id === deviceId ? 'on' : ''} onClick={() => onDevice(d.id)}>
              {camName(d.label, i)}
            </button>
          ))}
        </div>
      )}

      <div
        ref={box}
        className="calib__view"
        style={{ aspectRatio: String(ratio) }}
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <VideoHost video={video} className="calib__video" />
        <svg className="calib__overlay" viewBox="0 0 1 1" preserveAspectRatio="none">
          {h &&
            Array.from({ length: 90 }, (_, i) => i + 1).map((n) => {
              const p = applyH(h, holeXY(n).x, holeXY(n).y);
              const on = track?.occupied.has(n);
              return (
                <ellipse
                  key={n}
                  cx={p.x}
                  cy={p.y}
                  rx={0.009}
                  ry={0.009 * ratio}
                  className={on ? 'calib__hole calib__hole--on' : 'calib__hole'}
                />
              );
            })}
          {h &&
            (() => {
              const p = applyH(h, POCKET.x, POCKET.y);
              return <ellipse cx={p.x} cy={p.y} rx={0.016} ry={0.016 * ratio} className={track?.pocket ? 'calib__hole calib__hole--on' : 'calib__hole'} />;
            })()}
        </svg>
        {points.map((p, i) => (
          <div
            key={i}
            className="calib__handle"
            style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
            onPointerDown={(e) => {
              drag.current = i;
              (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            }}
            onPointerMove={move}
            onPointerUp={() => (drag.current = null)}
          >
            <span>{CALIB_HOLES[i]}</span>
          </div>
        ))}
      </div>

      <p className="muted small center-text">
        Deja el iPhone fijo viendo todo el bingo (mejor con 0,5x). Arrastra cada marca encima de su agujero: 1, 10, 81 y 90. Los puntos
        deben caer en todos los agujeros; los que tengan bola se ven en blanco.
      </p>
      {calib && (
        <button
          type="button"
          className="btn btn--plain"
          onClick={() => {
            onSave(null);
            onClose();
          }}
        >
          Quitar el ajuste
        </button>
      )}
    </div>
  );
}
