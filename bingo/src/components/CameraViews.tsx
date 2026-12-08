import { useEffect, useRef, useState } from 'react';

import { applyH } from '../lib/homography';
import { CALIB_HOLES, holeXY, POCKET } from '../lib/tray';
import { calibH, camName, parkVideo, type CamDevice, type Calib, type ScanResult, type TrackSnapshot } from '../lib/useTableCamera';

/** Coloca el <video> de la cámara (que es siempre el mismo) dentro de este hueco. */
function VideoHost({ video, className }: { video: HTMLVideoElement; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    el.appendChild(video);
    void video.play().catch(() => {});
    return () => {
      // No lo dejamos suelto: Safari dejaría de darle imágenes (se "congela").
      if (video.parentElement === el) parkVideo(video);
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
  onScan,
  hasEmpty,
  first = false,
}: {
  video: HTMLVideoElement;
  devices: CamDevice[];
  deviceId?: string;
  onDevice: (id: string) => void;
  calib: Calib | null;
  track: TrackSnapshot | null;
  onSave: (c: Calib | null) => void;
  onClose: () => void;
  onScan: () => Promise<ScanResult>;
  hasEmpty: boolean;
  /** Primera vez: se explica paso a paso y no se puede cerrar sin escanear (solo saltar). */
  first?: boolean;
}) {
  const [points, setPoints] = useState(calib?.points ?? DEFAULT_POINTS);
  const [touched, setTouched] = useState(false);
  const [scan, setScan] = useState<'idle' | 'busy' | 'ok' | 'manual'>(calib && hasEmpty ? 'ok' : 'idle');
  const [matched, setMatched] = useState(0);
  const ready = hasEmpty && (!!calib || touched);

  const doScan = async () => {
    setScan('busy');
    const r = await onScan();
    if (r.points) {
      setPoints(r.points);
      setMatched(r.matched);
      setScan('ok');
    } else setScan('manual');
    setTouched(true);
  };
  // 90° más: por si el móvil mira el bingo de lado o desde el otro lado.
  const rotate = () => {
    setPoints(([p1, p10, p81, p90]) => [p81, p1, p90, p10]);
    setTouched(true);
  };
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
    if (!touched) return;
    const t = setTimeout(() => onSave({ deviceId, points }), 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, touched]);

  const move = (e: React.PointerEvent) => {
    if (drag.current === null || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    setPoints((p) => p.map((q, i) => (i === drag.current ? { x, y } : q)));
    setTouched(true);
  };

  const backCams = devices.filter((d) => !/front|frontal|delantera/i.test(d.label));

  return (
    <div className="calib">
      <div className="calib__top">
        <button type="button" className="chip" onClick={onClose}>
          {first ? 'Saltar' : 'Cerrar'}
        </button>
        <b>{first ? 'Primero, el bingo' : 'Cámara del bingo'}</b>
        <button type="button" className="chip chip--primary" onClick={onClose} disabled={!ready}>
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
        {scan === 'busy' && <div className="calib__scanning" />}
        <svg className="calib__overlay" viewBox="0 0 1 1" preserveAspectRatio="none">
          {h && scan !== 'idle' && scan !== 'busy' &&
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
          {h && scan !== 'idle' && scan !== 'busy' &&
            (() => {
              const p = applyH(h, POCKET.x, POCKET.y);
              return <ellipse cx={p.x} cy={p.y} rx={0.016} ry={0.016 * ratio} className={track?.pocket ? 'calib__hole calib__hole--on' : 'calib__hole'} />;
            })()}
        </svg>
        {scan !== 'idle' && scan !== 'busy' && points.map((p, i) => (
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

      {scan === 'idle' || scan === 'busy' ? (
        <>
          <ol className="calib__steps">
            <li>Deja el móvil fijo mirando todo el bingo (mejor con 0,5x).</li>
            <li>Quita todas las bolas de la bandeja.</li>
            <li>Pulsa escanear y no toques nada un segundo.</li>
          </ol>
          <button type="button" className="btn btn--primary" onClick={doScan} disabled={scan === 'busy'}>
            {scan === 'busy' ? 'Escaneando…' : 'Escanear el bingo'}
          </button>
        </>
      ) : (
        <>
          <p className="calib__msg">
            {scan === 'ok'
              ? matched
                ? `✓ He encontrado ${matched} agujeros. Mira que los puntos azules caen en los agujeros; si no, arrastra las marcas 1, 10, 81 y 90.`
                : 'Mira que los puntos azules caen en los agujeros; si no, arrastra las marcas 1, 10, 81 y 90.'
              : 'No encuentro bien los agujeros. Arrastra cada marca encima de su agujero: 1, 10, 81 y 90.'}
          </p>
          <div className="row row--center">
            <button type="button" className="chip" onClick={rotate}>
              Girar números
            </button>
            <button type="button" className="chip" onClick={doScan}>
              Escanear otra vez
            </button>
          </div>
          {ready && (
            <button type="button" className="btn btn--primary" onClick={onClose}>
              {first ? 'Listo, a invitar' : 'Listo'}
            </button>
          )}
          {track && (
            <p className={`calib__live${track.occupied.size + track.loose.length ? ' calib__live--warn' : ''}`}>
              {track.occupied.size + track.loose.length === 0
                ? 'Ahora mismo veo 0 bolas ✓'
                : `Ahora mismo veo ${track.occupied.size + track.loose.length} bola${track.occupied.size + track.loose.length > 1 ? 's' : ''}${track.occupied.size ? ` (${[...track.occupied].slice(0, 6).join(', ')})` : ''}. Si el bingo está vacío, algo va mal: escanea otra vez.`}
            </p>
          )}
          <p className="muted small center-text">Pon una bola en un agujero para probar: se tiene que ver en blanco. Si mueves el móvil, vuelve a escanear.</p>
        </>
      )}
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
