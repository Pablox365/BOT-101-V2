import { IconBack } from '../components/icons';
import { useCallback, useEffect, useRef, useState } from 'react';

import { BallCamera } from '../components/BallCamera';
import { Ball, Board, Conn, LastBalls } from '../components/ui';
import type { GameState } from '../lib/game';
import { useChannel, type Msg } from '../lib/realtime';

/** Un móvil fijo que solo mira las bolas y se las manda al administrador. */
export function Cam({ code, adminKey }: { code: string; adminKey: string }) {
  const [game, setGame] = useState<GameState | null>(null);
  const [pick, setPick] = useState(false);
  const onMsg = useCallback((m: Msg) => {
    if (m.t === 'state' && m.state?.code === code) setGame(m.state);
  }, [code]);
  const { status, send } = useChannel(code, onMsg, () => send({ t: 'hello' }));
  const drawn = game?.drawn ?? [];
  const [cand, setCand] = useState<number | null>(null);
  const [count, setCount] = useState(3);
  const rejected = useRef<number | null>(null);
  const drawnRef = useRef(drawn);
  drawnRef.current = drawn;
  const sendBall = useCallback(
    (n: number) => {
      send({ t: 'ball', n, key: adminKey });
      setCand(null);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [adminKey],
  );
  const onRead = useCallback((n: number) => {
    if (drawnRef.current.includes(n) || n === rejected.current) return;
    setCand((c) => (c === null ? (setCount(3), n) : c));
  }, []);
  useEffect(() => {
    if (cand === null) return;
    const t = setTimeout(() => (count <= 1 ? sendBall(cand) : setCount(count - 1)), 1000);
    return () => clearTimeout(t);
  }, [cand, count, sendBall]);

  return (
    <div className="screen">
      <header className="nav">
        <a href="#/" className="nav__btn" aria-label="Inicio"><IconBack /></a>
        <div className="nav__title">
          <span className="nav__code">Cámara · {code}</span>
          <Conn status={game ? status : 'connecting'} />
        </div>
        <span />
      </header>
      {!game && <p className="muted small center-text">Esperando al móvil del administrador (tiene que tener la partida abierta)…</p>}
      <div className="stage stage--compact">
        <Ball n={drawn[drawn.length - 1] ?? null} size={90} fresh />
        <LastBalls drawn={drawn} />
      </div>
      <BallCamera onRead={onRead} />
      {cand !== null && (
        <div className="sheet">
          <div className="sheet__body">
            <Ball n={cand} size={110} fresh />
            <div className="row row--center">
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  rejected.current = cand;
                  setCand(null);
                }}
              >
                No es ese
              </button>
              <button type="button" className="btn btn--gold btn--big" onClick={() => sendBall(cand)}>
                ¡Sale el {cand}! ({count})
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="row row--center">
        <button type="button" className="btn btn--ghost btn--small" onClick={() => setPick(!pick)}>
          {pick ? 'Ocultar números' : 'Sacar a mano'}
        </button>
        <button type="button" className="btn btn--ghost btn--small" disabled={!drawn.length} onClick={() => send({ t: 'undo', key: adminKey })}>
          Deshacer última
        </button>
      </div>
      {pick && (
        <Board
          drawn={drawn}
          onPick={(n) => {
            if (!drawn.includes(n) && confirm(`¿Ha salido el ${n}?`)) sendBall(n);
          }}
        />
      )}
    </div>
  );
}
