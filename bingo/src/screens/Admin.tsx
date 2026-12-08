import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { BallCamera } from '../components/BallCamera';
import { Machine } from '../components/Machine';
import { Ball, Board, CardView, Conn, LastBalls, Qr, Section } from '../components/ui';
import {
  cardProgress,
  confirmWins,
  displayName,
  drawBall,
  euros,
  pendingWins,
  playerBet,
  prizeEach,
  prizes,
  removePlayer,
  restart,
  setConfig,
  setPaid,
  totalCards,
  undoBall,
  upsertPlayer,
  type GameState,
  type Player,
} from '../lib/game';
import { loadAdmin, loadPref, saveAdmin, savePref, sayNumber, vibrate } from '../lib/local';
import { useChannel, type Msg } from '../lib/realtime';
import { useVoice, voiceSupported } from '../lib/useVoice';

type Tab = 'juego' | 'jugadores' | 'qr';

export function Admin({ code }: { code: string }) {
  const saved = useMemo(() => loadAdmin(code), [code]);
  if (!saved) {
    return (
      <div className="center">
        <p>Esta partida no se creó en este móvil.</p>
        <a className="btn btn--gold" href={`#/j/${code}`}>
          Entrar como jugador
        </a>
        <a className="btn btn--ghost" href="#/">
          Inicio
        </a>
      </div>
    );
  }
  return <AdminGame code={code} adminKey={saved.key} initial={saved.state} />;
}

function AdminGame({ code, adminKey, initial }: { code: string; adminKey: string; initial: GameState }) {
  const [state, setState] = useState(initial);
  const [tab, setTab] = useState<Tab>(Object.keys(initial.players).length ? 'juego' : 'qr');
  const [camera, setCamera] = useState(() => loadPref('camera', false));
  const [listen, setListen] = useState(() => loadPref('listen', false));
  const [rolling, setRolling] = useState(false);
  const [rollId, setRollId] = useState(0);
  const [showBoard, setShowBoard] = useState(false);
  /** Número que se propone (de la cámara, la voz o tocando el dibujo) y espera confirmación. */
  const [pick, setPick] = useState<{ n: number; from: 'cam' | 'voz' | 'mano' } | null>(null);
  const [countdown, setCountdown] = useState(0);
  const rejected = useRef<number | null>(null);
  const [sound, setSound] = useState(() => loadPref('sound', true));
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const stateRef = useRef(state);
  stateRef.current = state;

  const onMsg = useCallback(
    (m: Msg) => {
      switch (m.t) {
        case 'hello':
          send({ t: 'state', state: stateRef.current });
          break;
        case 'join':
          if (m.player?.id && Array.isArray(m.player.cards)) setState((s) => upsertPlayer(s, m.player));
          break;
        case 'leave':
          setState((s) => removePlayer(s, m.id));
          break;
        case 'ball':
          if (m.key === adminKey) setState((s) => drawBall(s, m.n));
          break;
        case 'undo':
          if (m.key === adminKey) setState((s) => undoBall(s));
          break;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [adminKey],
  );
  const { status, send } = useChannel(code, onMsg, () => send({ t: 'state', state: stateRef.current }));

  // Guardar y mandar a todos cada cambio.
  useEffect(() => {
    saveAdmin(code, { key: adminKey, state });
    send({ t: 'state', state });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.rev, code, adminKey]);

  // Por si a alguien se le perdió un mensaje: reenviamos de vez en cuando.
  useEffect(() => {
    const t = setInterval(() => send({ t: 'state', state: stateRef.current }), 8000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cantar cada bola nueva.
  const lastBall = state.drawn[state.drawn.length - 1] ?? null;
  const prevBall = useRef(lastBall);
  useEffect(() => {
    if (lastBall !== null && lastBall !== prevBall.current) {
      if (sound) sayNumber(lastBall);
      vibrate(60);
    }
    prevBall.current = lastBall;
  }, [lastBall, sound]);

  const draw = useCallback(
    (n: number) => {
      setState((s) => drawBall(s, n));
      setRolling(false);
      setPick(null);
      rejected.current = null;
    },
    [],
  );

  const rollingRef = useRef(rolling);
  rollingRef.current = rolling;
  const pickRef = useRef(pick);
  pickRef.current = pick;

  /** La cámara o la voz creen haber visto/oído un número. */
  const propose = useCallback((n: number, from: 'cam' | 'voz') => {
    const s = stateRef.current;
    if (s.drawn.includes(n) || s.phase === 'done' || pickRef.current) return;
    // Si dijiste "ese no", la cámara no insiste con el mismo número; la voz sí puede.
    if (from === 'cam' && n === rejected.current) return;
    setPick({ n, from });
    // Si acabas de soltar una bola o lo has cantado tú, se confirma solo tras una cuenta atrás.
    setCountdown(rollingRef.current || from === 'voz' ? 3 : 0);
  }, []);

  const voice = useVoice(listen && state.phase !== 'done', (n) => propose(n, 'voz'));

  useEffect(() => {
    if (!pick || countdown <= 0) return;
    const t = setTimeout(() => {
      if (countdown === 1) draw(pick.n);
      else setCountdown(countdown - 1);
    }, 1000);
    return () => clearTimeout(t);
  }, [pick, countdown, draw]);

  const startRoll = () => {
    setRolling(true);
    setRollId((r) => r + 1);
    send({ t: 'rolling', on: true });
  };
  const cancelRoll = () => {
    setRolling(false);
    send({ t: 'rolling', on: false });
  };

  const players = Object.values(state.players).sort((a, b) => a.joinedAt - b.joinedAt);
  const pr = prizes(state);
  const pending = pendingWins(state).filter((w) => !dismissed.has(`${state.phase}:${w.cardId}`));
  const joinUrl = `${location.origin}${location.pathname}#/j/${code}`;
  const camUrl = `${location.origin}${location.pathname}#/cam/${code}/${adminKey}`;

  const cardLabel = (p: Player, cardId: string) => {
    const i = p.cards.findIndex((c) => c.id === cardId);
    return `${displayName(p)} · cartón ${i + 1}`;
  };

  return (
    <div className="screen">
      <header className="top">
        <a href="#/" className="top__home" aria-label="Inicio">
          ←
        </a>
        <div className="top__title">
          <span className="code">{code}</span>
          <Conn status={status} />
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label={sound ? 'Silenciar' : 'Activar voz'}
          onClick={() => {
            setSound(!sound);
            savePref('sound', !sound);
          }}
        >
          {sound ? '🔊' : '🔇'}
        </button>
      </header>

      <nav className="tabs">
        {(
          [
            ['juego', '🎱 Juego'],
            ['jugadores', `👥 Jugadores (${players.length})`],
            ['qr', '📲 Invitar'],
          ] as const
        ).map(([t, label]) => (
          <button key={t} type="button" className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </nav>

      {pending.length > 0 && (
        <div className="winbar">
          <div className="winbar__title">🎉 ¡{state.phase === 'linea' ? 'LÍNEA' : 'BINGO'}!</div>
          {pending.map((w) => {
            const p = state.players[w.playerId];
            return p ? <div key={w.cardId}>{cardLabel(p, w.cardId)}</div> : null;
          })}
          <div className="row">
            <button
              type="button"
              className="btn btn--gold"
              onClick={() => {
                setState((s) => confirmWins(s, pending));
                setDismissed(new Set());
              }}
            >
              Confirmar premio
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setDismissed((d) => new Set([...d, ...pending.map((w) => `${state.phase}:${w.cardId}`)]))}
            >
              No vale
            </button>
          </div>
        </div>
      )}

      {tab === 'juego' && (
        <>
          <div className="stage stage--compact">
            <div className="stage__phase">
              {
                {
                  lobby: 'Esperando la primera bola',
                  linea: 'Se juega la LÍNEA',
                  bingo: 'Se juega el BINGO',
                  done: '¡Partida terminada!',
                }[state.phase]
              }
              {' · '}
              {state.drawn.length}/90
            </div>
            <Machine
              drawn={state.drawn}
              rolling={rolling}
              rollId={rollId}
              onHole={state.phase === 'done' ? undefined : (n) => !state.drawn.includes(n) && (setPick({ n, from: 'mano' }), setCountdown(0))}
            />
            {rolling ? (
              <p className="center-text">
                <b>¿Qué bola ha salido?</b>
                <br />
                <span className="muted small">
                  {camera ? 'Enséñasela a la cámara' : ''}
                  {camera && listen ? ', c' : listen ? 'C' : ''}
                  {listen ? 'ántala en voz alta' : ''}
                  {camera || listen ? ' o t' : 'T'}oca su agujero en el dibujo.
                </span>
              </p>
            ) : (
              lastBall !== null &&
              state.phase !== 'done' && (
                <p className="center-text muted small">
                  Pon la bola <b>{lastBall}</b> en el agujero azul.
                </p>
              )
            )}
          </div>

          <Winners state={state} />

          {state.phase !== 'done' && (
            <div className="row row--center">
              {rolling ? (
                <button type="button" className="btn btn--ghost" onClick={cancelRoll}>
                  Cancelar
                </button>
              ) : (
                <button type="button" className="btn btn--gold draw-btn" onClick={startRoll}>
                  🎱 Sacar bola
                </button>
              )}
              <button type="button" className="btn btn--ghost" disabled={!state.drawn.length || rolling} onClick={() => setState(undoBall)}>
                ↶ Deshacer
              </button>
            </div>
          )}
          {state.phase !== 'done' && (
            <div className="row row--center">
              <button
                type="button"
                className={`btn btn--small ${camera ? 'listen--on' : 'btn--ghost'}`}
                onClick={() => {
                  setCamera(!camera);
                  savePref('camera', !camera);
                }}
              >
                📷 Cámara {camera ? 'ON' : 'OFF'}
              </button>
              {voiceSupported && (
                <button
                  type="button"
                  className={`btn btn--small listen ${listen ? 'listen--on' : 'btn--ghost'}`}
                  onClick={() => {
                    setListen(!listen);
                    savePref('listen', !listen);
                  }}
                >
                  🎤 Escuchar mi voz {listen ? 'ON' : 'OFF'}
                </button>
              )}
            </div>
          )}
          {listen && <div className="heard">{voice.error || (voice.heard ? `Oigo: “${voice.heard}”` : 'Escuchando…')}</div>}
          {camera && state.phase !== 'done' && <BallCamera mini onRead={(n) => propose(n, 'cam')} />}

          <Section
            title="Bolas que han salido"
            right={
              <button type="button" className="btn btn--small btn--ghost" onClick={() => setShowBoard(!showBoard)}>
                {showBoard ? 'Ocultar' : 'Ver tablero'}
              </button>
            }
          >
            <LastBalls drawn={[...state.drawn, -1]} count={8} />
            {showBoard && <Board drawn={state.drawn} />}
          </Section>

          <BoteSection state={state} onChange={(c) => setState((s) => setConfig(s, c))} />

          <div className="row row--center">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                if (confirm('¿Empezar otra partida con los mismos jugadores y cartones?')) setState(restart);
              }}
            >
              🔄 Nueva partida
            </button>
          </div>
        </>
      )}

      {tab === 'jugadores' && (
        <Section title="Jugadores" right={<span className="muted small">{totalCards(state)} cartones · bote {euros(pr.pot)}</span>}>
          {!players.length && <p className="muted">Aún no hay nadie. Enséñales el QR de “Invitar”.</p>}
          {players.map((p) => (
            <PlayerRow
              key={p.id}
              p={p}
              state={state}
              onPaid={(v) => setState((s) => setPaid(s, p.id, v))}
              onRemove={() => {
                if (confirm(`¿Quitar a ${displayName(p)}?`)) setState((s) => removePlayer(s, p.id));
              }}
            />
          ))}
        </Section>
      )}

      {tab === 'qr' && (
        <>
          <Section title="Que se unan">
            <div className="qrbox">
              <Qr text={joinUrl} size={260} />
              <div className="qrbox__code">
                Código <b>{code}</b>
              </div>
              <p className="muted small">Escanead con la cámara del móvil. No hay que instalar nada.</p>
              <ShareButton url={joinUrl} />
            </div>
          </Section>
          <Section title="¿Otro móvil hace de cámara?">
            <p className="muted small">
              Si quieres dejar un móvil fijo apuntando a las bolas, escanea este QR con él. Las bolas que lea aparecerán aquí y en
              todos los móviles. Este QR es solo para la cámara: no lo enseñes a los jugadores.
            </p>
            <details>
              <summary className="btn btn--ghost">Mostrar QR de la cámara</summary>
              <div className="qrbox">
                <Qr text={camUrl} size={200} />
              </div>
            </details>
          </Section>
        </>
      )}

      {pick !== null && (
        <div className="sheet" onClick={() => setPick(null)}>
          <div className="sheet__body" onClick={(e) => e.stopPropagation()}>
            <Ball n={pick.n} size={110} fresh />
            <p>
              {pick.from === 'cam' ? 'La cámara ve el ' : pick.from === 'voz' ? 'He oído el ' : '¿Ha salido el '}
              {pick.n}
              {pick.from === 'mano' ? '?' : ''}
            </p>
            <div className="row row--center">
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  rejected.current = pick.n;
                  setPick(null);
                }}
              >
                No es ese
              </button>
              <button type="button" className="btn btn--gold btn--big" onClick={() => draw(pick.n)}>
                ¡Sale el {pick.n}!{countdown > 0 ? ` (${countdown})` : ''}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ShareButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn--ghost btn--small"
      onClick={async () => {
        if (navigator.share) {
          try {
            await navigator.share({ title: 'Bingo en familia', text: '¡Únete al bingo!', url });
            return;
          } catch {
            /* cancelado */
          }
        }
        await navigator.clipboard?.writeText(url);
        setCopied(true);
      }}
    >
      {copied ? 'Enlace copiado ✓' : '🔗 Compartir enlace'}
    </button>
  );
}

export function Winners({ state }: { state: GameState }) {
  if (!state.winners.length) return null;
  const kinds = (['linea', 'bingo'] as const).filter((k) => state.winners.some((w) => w.kind === k));
  return (
    <div className="winners">
      {kinds.map((k) => {
        const names = [
          ...new Set(
            state.winners
              .filter((w) => w.kind === k)
              .map((w) => state.players[w.playerId])
              .filter(Boolean)
              .map((p) => displayName(p)),
          ),
        ];
        return (
          <div key={k} className={`winners__item winners__item--${k}`}>
            <span className="winners__kind">{k === 'linea' ? 'Línea' : 'Bingo'}</span>
            <span className="winners__names">{names.join(', ') || '—'}</span>
            <span className="winners__prize">
              {euros(prizeEach(state, k))}
              {names.length > 1 ? ' c/u' : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function BoteSection({ state, onChange }: { state: GameState; onChange: (c: GameState['config']) => void }) {
  const pr = prizes(state);
  const { price, lineaPct } = state.config;
  return (
    <Section title="Bote">
      <div className="pot">
        <div>
          <span className="pot__label">Bote</span>
          <span className="pot__value">{euros(pr.pot)}</span>
        </div>
        <div>
          <span className="pot__label">Línea</span>
          <span className="pot__value">{euros(pr.linea)}</span>
        </div>
        <div>
          <span className="pot__label">Bingo</span>
          <span className="pot__value">{euros(pr.bingo)}</span>
        </div>
      </div>
      <div className="form">
        <label>
          Precio por cartón (€)
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step={0.1}
            value={price}
            onChange={(e) => onChange({ price: Math.max(0, Number(e.target.value) || 0), lineaPct })}
          />
        </label>
        <label>
          Reparto: línea {lineaPct}% · bingo {100 - lineaPct}%
          <input
            type="range"
            min={0}
            max={60}
            step={5}
            value={lineaPct}
            onChange={(e) => onChange({ price, lineaPct: Number(e.target.value) })}
          />
        </label>
      </div>
    </Section>
  );
}

function PlayerRow({
  p,
  state,
  onPaid,
  onRemove,
}: {
  p: Player;
  state: GameState;
  onPaid: (v: boolean) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(false);
  const best = p.cards.reduce(
    (acc, c) => {
      const pr = cardProgress(c, state.drawn);
      return { linea: Math.min(acc.linea, pr.missingLinea), bingo: Math.min(acc.bingo, pr.missingBingo) };
    },
    { linea: 5, bingo: 15 },
  );
  return (
    <div className="prow">
      <div className="prow__main" onClick={() => setOpen(!open)}>
        <div>
          <div className="prow__name">{displayName(p)}</div>
          <div className="muted small">
            {p.cards.length} {p.cards.length === 1 ? 'cartón' : 'cartones'} · {euros(playerBet(state, p))}
            {state.drawn.length > 0 && ` · le faltan ${state.phase === 'linea' ? `${best.linea} para línea` : `${best.bingo} para bingo`}`}
          </div>
        </div>
        <label className="paid" onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={!!p.paid} onChange={(e) => onPaid(e.target.checked)} />
          {p.paid ? 'Pagado' : 'Sin pagar'}
        </label>
      </div>
      {open && (
        <div className="prow__cards">
          {p.cards.map((c, i) => (
            <CardView key={c.id} card={c} drawn={state.drawn} index={i} />
          ))}
          <button type="button" className="btn btn--small btn--danger" onClick={onRemove}>
            Quitar jugador
          </button>
        </div>
      )}
    </div>
  );
}
