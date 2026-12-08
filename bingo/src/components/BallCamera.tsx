import { useEffect, useRef, useState } from 'react';

import { stableReading } from '../lib/game';
import { preloadBallReader, readBall } from '../lib/ocr';

type Props = {
  /** Se llama cada vez que la cámara ve claro un número (puede repetirse). */
  onRead: (n: number) => void;
  /** Miniatura en una esquina en vez de vídeo grande. */
  mini?: boolean;
};

/**
 * La cámara apunta a donde sale la bola (o a la bola que le enseñas) y lee
 * el número del centro. Cuando lo ve igual varias veces seguidas, avisa.
 */
export function BallCamera({ onRead, mini = false }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'starting' | 'loading' | 'ready' | 'error'>('starting');
  const [error, setError] = useState('');
  const [seeing, setSeeing] = useState<{ ball: boolean; n: number | null }>({ ball: false, n: null });
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stop = false;
    const history: (number | null)[] = [];

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (stop) return;
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play();
        setState('loading');
        await preloadBallReader();
        if (stop) return;
        setState('ready');
        while (!stop) {
          const read = await readBall(v).catch(() => ({ ball: false, n: null }));
          const n = read.n;
          history.push(n);
          if (history.length > 6) history.shift();
          setSeeing(read);
          const stable = stableReading(history);
          if (stable !== null) onReadRef.current(stable);
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch (e) {
        console.error(e);
        setState('error');
        setError(
          e instanceof DOMException && e.name === 'NotAllowedError'
            ? 'Has denegado la cámara. Actívala en los permisos del navegador.'
            : 'No se ha podido abrir la cámara.',
        );
      }
    })();

    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className={`cam${mini ? ' cam--mini' : ''}`}>
      <div className={`cam__view${seeing.ball ? ' cam__view--ball' : ''}`}>
        <video ref={videoRef} playsInline muted />
        <div className="cam__guide" />
        <div className="cam__hint">
          {state === 'starting' && 'Abriendo cámara…'}
          {state === 'loading' && (mini ? 'Cargando…' : 'Preparando el lector de números…')}
          {state === 'ready' &&
            (seeing.n ? `Veo el ${seeing.n}` : seeing.ball ? 'Leyendo…' : mini ? 'Enséñame la bola' : 'Acerca la bola al círculo')}
          {state === 'error' && error}
        </div>
      </div>
    </div>
  );
}
