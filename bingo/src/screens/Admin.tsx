import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { BallCamera } from '../components/BallCamera';
import { IconBack, IconBall, IconCamera, IconMic, IconQr, IconShare, IconSound, IconUndo, IconUsers } from '../components/icons';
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

  const phaseText = {
    lobby: 'Esperando la primera bola',
    linea: 'Se juega la línea',
    bingo: 'Se juega el bingo',
    done: 'Partida terminada',
  }[state.phase];

  return (
    <div className="screen screen--tabs">
      <header className="nav">
        <a href="#/" className="nav__btn" aria-label="Inicio">
          <IconBack />
        </a>
        <div className="nav__title">
          <span className="nav__code">{code}</span>
          <Conn status={status} />
        </div>
        <button
          type="button"
          className="nav__btn"
          aria-label={sound ? 'Silenciar' : 'Cantar los números'}
          onClick={() => {
            setSound(!sound);
            savePref('sound', !sound);
          }}
        >
          <IconSound on={sound} />
        </button>
      </header>

      {pending.length > 0 && (
        <div className="winbar">
          <div className="winbar__title">¡{state.phase === 'linea' ? 'Línea' : 'Bingo'}!</div>
          {pending.map((w) => {
            const p = state.players[w.playerId];
            return p ? (
              <div key={w.cardId} className="winbar__who">
                {cardLabel(p, w.cardId)}
              </div>
            ) : null;
          })}
          <div className="row">
            <button
              type="button"
              className="btn btn--dark"
              onClick={() => {
                setState((s) => confirmWins(s, pending));
                setDismissed(new Set());
              }}
            >
              Confirmar premio
            </button>
            <button
              type="button"
              className="btn btn--line-dark"
              onClick={() => setDismissed((d) => new Set([...d, ...pending.map((w) => `${state.phase}:${w.cardId}`)]))}
            >
              No vale
            </button>
          </div>
        </div>
      )}

      <div key={tab} className="tabpage">
        {tab === 'juego' && (
          <>
            <div className="eyebrow">
              {phaseText} · {state.drawn.length}/90
            </div>
            <Machine
              drawn={state.drawn}
              rolling={rolling}
              rollId={rollId}
              onHole={state.phase === 'done' ? undefined : (n) => !state.drawn.includes(n) && (setPick({ n, from: 'mano' }), setCountdown(0))}
            />
            <p className="hint">
              {rolling
                ? (() => {
                    const t = [camera && 'enséñale la bola a la cámara', listen && 'cántala', 'toca su agujero'].filter(Boolean) as string[];
                    const txt = t.length > 1 ? `${t.slice(0, -1).join(', ')} o ${t[t.length - 1]}` : t[0];
                    return txt.charAt(0).toUpperCase() + txt.slice(1);
                  })()
                : lastBall !== null && state.phase !== 'done'
                  ? `Pon el ${lastBall} en el agujero que parpadea`
                  : state.phase === 'done'
                    ? '¡Enhorabuena a los ganadores!'
                    : 'Pulsa «Sacar bola» cuando caiga la primera'}
            </p>

            <Winners state={state} />

            {state.phase !== 'done' && (
              <div className="actions">
                <button
                  type="button"
                  className={`round ${camera ? 'round--on' : ''}`}
                  aria-pressed={camera}
                  onClick={() => {
                    setCamera(!camera);
                    savePref('camera', !camera);
                  }}
                >
                  <IconCamera />
                  <span>Cámara</span>
                </button>
                {rolling ? (
                  <button type="button" className="btn btn--primary btn--xl btn--waiting" onClick={cancelRoll}>
                    Cancelar
                  </button>
                ) : (
                  <button type="button" className="btn btn--primary btn--xl" onClick={startRoll}>
                    Sacar bola
                  </button>
                )}
                {voiceSupported ? (
                  <button
                    type="button"
                    className={`round ${listen ? 'round--on' : ''}`}
                    aria-pressed={listen}
                    onClick={() => {
                      setListen(!listen);
                      savePref('listen', !listen);
                    }}
                  >
                    <IconMic />
                    <span>Voz</span>
                  </button>
                ) : (
                  <span className="round round--ghost" />
                )}
              </div>
            )}
            {listen && state.phase !== 'done' && (
              <div className="heard">{voice.error || (voice.heard ? `«${voice.heard}»` : 'Te escucho…')}</div>
            )}
            {camera && state.phase !== 'done' && <BallCamera mini onRead={(n) => propose(n, 'cam')} />}

            <Section
              title="Han salido"
              right={
                <div className="row row--tight">
                  <button type="button" className="chip" disabled={!state.drawn.length || rolling} onClick={() => setState(undoBall)}>
                    <IconUndo /> Deshacer
                  </button>
                  <button type="button" className="chip" onClick={() => setShowBoard(!showBoard)}>
                    {showBoard ? 'Menos' : 'Tablero'}
                  </button>
                </div>
              }
            >
              {state.drawn.length ? <LastBalls drawn={[...state.drawn, -1]} count={10} /> : <p className="muted small">Todavía ninguna.</p>}
              {showBoard && <Board drawn={state.drawn} />}
            </Section>

            <BoteSection state={state} onChange={(c) => setState((s) => setConfig(s, c))} />

            <button
              type="button"
              className="btn btn--plain"
              onClick={() => {
                if (confirm('¿Empezar otra partida con los mismos jugadores y cartones?')) setState(restart);
              }}
            >
              Nueva partida con los mismos cartones
            </button>
          </>
        )}

        {tab === 'jugadores' && (
          <>
            <h1 className="large-title">Jugadores</h1>
            <div className="stats">
              <div>
                <b>{players.length}</b>
                <span>jugando</span>
              </div>
              <div>
                <b>{totalCards(state)}</b>
                <span>cartones</span>
              </div>
              <div>
                <b>{euros(pr.pot)}</b>
                <span>bote</span>
              </div>
            </div>
            {!players.length && <p className="muted center-text">Aún no hay nadie. Enséñales el QR en «Invitar».</p>}
            <div className="list">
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
            </div>
          </>
        )}

        {tab === 'qr' && (
          <>
            <h1 className="large-title">Invitar</h1>
            <div className="qrbox">
              <Qr text={joinUrl} size={250} />
              <div className="qrbox__code">{code}</div>
              <p className="muted small center-text">Que lo escaneen con la cámara del iPhone. No hay que instalar nada.</p>
              <ShareButton url={joinUrl} />
            </div>
            <details className="more">
              <summary>¿Otro iPhone hace de cámara fija?</summary>
              <p className="muted small">
                Escanea este QR con el iPhone que vaya a apuntar a las bolas. Lo que lea aparecerá aquí y en todos los móviles. No lo
                enseñes a los jugadores.
              </p>
              <div className="qrbox">
                <Qr text={camUrl} size={190} />
              </div>
            </details>
          </>
        )}
      </div>

      <nav className="tabbar">
        {(
          [
            ['juego', 'Juego', <IconBall key="i" />],
            ['jugadores', 'Jugadores', <IconUsers key="i" />],
            ['qr', 'Invitar', <IconQr key="i" />],
          ] as const
        ).map(([t, label, icon]) => (
          <button key={t} type="button" className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
            {icon}
            <span>{label}</span>
            {t === 'jugadores' && players.length > 0 && <i className="badge">{players.length}</i>}
          </button>
        ))}
      </nav>

      {pick !== null && (
        <div className="sheet" onClick={() => setPick(null)}>
          <div className="sheet__body" onClick={(e) => e.stopPropagation()}>
            <div className="sheet__grab" />
            <span className="muted small">
              {pick.from === 'cam' ? 'La cámara ve' : pick.from === 'voz' ? 'He oído' : '¿Ha salido?'}
            </span>
            <Ball n={pick.n} size={128} fresh />
            {countdown > 0 && (
              <div className="countdown">
                <i style={{ animationDuration: '3s' }} key={pick.n} />
              </div>
            )}
            <button type="button" className="btn btn--primary btn--block" onClick={() => draw(pick.n)}>
              Sale el {pick.n}
            </button>
            <button
              type="button"
              className="btn btn--plain"
              onClick={() => {
                rejected.current = pick.n;
                setPick(null);
              }}
            >
              No es ese
            </button>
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
      className="btn btn--secondary"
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
      <IconShare /> {copied ? 'Enlace copiado' : 'Compartir enlace'}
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
  const step = (d: number) => onChange({ price: Math.max(0, Math.round((price + d) * 100) / 100), lineaPct });
  return (
    <Section title="Bote">
      <div className="pot">
        <div>
          <span className="pot__value">{euros(pr.pot)}</span>
          <span className="pot__label">Bote</span>
        </div>
        <div>
          <span className="pot__value">{euros(pr.linea)}</span>
          <span className="pot__label">Línea</span>
        </div>
        <div>
          <span className="pot__value">{euros(pr.bingo)}</span>
          <span className="pot__label">Bingo</span>
        </div>
      </div>
      <div className="cell">
        <span>Precio del cartón</span>
        <div className="mini-stepper">
          <button type="button" onClick={() => step(-0.5)} disabled={price <= 0} aria-label="Menos">
            −
          </button>
          <b>{euros(price)}</b>
          <button type="button" onClick={() => step(0.5)} aria-label="Más">
            +
          </button>
        </div>
      </div>
      <div className="cell cell--col">
        <span>Reparto</span>
        <div className="segmented">
          {[20, 30, 40, 50].map((v) => (
            <button key={v} type="button" className={lineaPct === v ? 'on' : ''} onClick={() => onChange({ price, lineaPct: v })}>
              {v}/{100 - v}
            </button>
          ))}
        </div>
        <span className="muted small">
          {lineaPct}% para la línea, {100 - lineaPct}% para el bingo
        </span>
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
        <div className="avatar">{p.name.slice(0, 1).toUpperCase()}</div>
        <div className="prow__text">
          <div className="prow__name">{displayName(p)}</div>
          <div className="muted small">
            {p.cards.length} {p.cards.length === 1 ? 'cartón' : 'cartones'} · {euros(playerBet(state, p))}
            {state.drawn.length > 0 && ` · le faltan ${state.phase === 'linea' ? `${best.linea} para línea` : `${best.bingo} para bingo`}`}
          </div>
        </div>
        <label className="paid" onClick={(e) => e.stopPropagation()}>
          <span>{p.paid ? 'Pagado' : 'Sin pagar'}</span>
          <input type="checkbox" className="switch" checked={!!p.paid} onChange={(e) => onPaid(e.target.checked)} />
        </label>
      </div>
      {open && (
        <div className="prow__cards">
          {p.cards.map((c, i) => (
            <CardView key={c.id} card={c} drawn={state.drawn} index={i} />
          ))}
          <button type="button" className="btn btn--plain btn--danger" onClick={onRemove}>
            Quitar jugador
          </button>
        </div>
      )}
    </div>
  );
}
