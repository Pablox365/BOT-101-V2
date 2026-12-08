import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { CalibrateSheet, CamMini } from '../components/CameraViews';
import { IconBack, IconBall, IconCamera, IconMic, IconQr, IconShare, IconSound, IconUndo, IconUsers } from '../components/icons';
import { holeXY, Machine } from '../components/Machine';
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
import { hasSetup, loadCalib, saveCalib, useTableCamera, type Calib, type TrackSnapshot } from '../lib/useTableCamera';
import { useVoice, voiceSupported } from '../lib/useVoice';

type From = 'cam' | 'voz' | 'mano' | 'hueco';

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
  const [camera, setCamera] = useState(() => loadPref('camera', false) || (!hasSetup() && !loadPref('setupSkipped', false)));
  const [listen, setListen] = useState(() => loadPref('listen', false));
  const [rolling, setRolling] = useState(false);
  const [rollId, setRollId] = useState(0);
  const [showBoard, setShowBoard] = useState(false);
  /** Aviso de la última bola cantada, con «Deshacer». */
  const [toast, setToast] = useState<{ n: number; from: From; id: number } | null>(null);
  // Primera vez: antes de invitar, escanear el bingo con la cámara.
  const [firstSetup, setFirstSetup] = useState(
    () => !hasSetup() && !loadPref('setupSkipped', false) && initial.drawn.length === 0,
  );
  const [calibOpen, setCalibOpen] = useState(firstSetup);
  const [calib, setCalib] = useState<Calib | null>(loadCalib);
  const [camDevice, setCamDevice] = useState<string | undefined>(() => calib?.deviceId ?? localStorage.getItem('bingo:camDevice') ?? undefined);
  const [track, setTrack] = useState<TrackSnapshot | null>(null);
  /** Números deshechos: la cámara no los vuelve a cantar hasta pasado un rato. */
  const rejected = useRef(new Map<number, number>());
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

  const rollingRef = useRef(rolling);
  rollingRef.current = rolling;

  /** Canta una bola al momento (sin preguntar) y deja un aviso para deshacerla. */
  const draw = useCallback((n: number, from: From) => {
    const s = stateRef.current;
    if (s.drawn.includes(n) || s.phase === 'done') return;
    if ((rejected.current.get(n) ?? 0) > Date.now() && from !== 'mano') return;
    setState((st) => drawBall(st, n));
    setRolling(false);
    setToast({ n, from, id: Date.now() });
  }, []);

  const undoLast = () => {
    const n = stateRef.current.drawn[stateRef.current.drawn.length - 1];
    if (n === undefined) return;
    rejected.current.set(n, Date.now() + 8000);
    setState(undoBall);
    setToast(null);
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const voice = useVoice(listen && state.phase !== 'done', (n) => draw(n, 'voz'));

  const startRoll = () => {
    setRolling(true);
    setRollId((r) => r + 1);
    send({ t: 'rolling', on: true });
  };
  const cancelRoll = () => {
    setRolling(false);
    send({ t: 'rolling', on: false });
  };

  // Lo que ve la cámara en la bandeja.
  const trackMemo = useRef({ pocket: false, seenEmpty: new Set<number>(), since: new Map<number, number>() });
  const onTrack = useCallback(
    (t: TrackSnapshot) => {
      setTrack(t);
      const m = trackMemo.current;
      const s = stateRef.current;
      if (s.phase === 'done') return;
      // Ha llegado una bola a la salida: empieza a "salir bola" sola.
      if (t.pocket && !m.pocket && !rollingRef.current) {
        setRolling(true);
        setRollId((r) => r + 1);
        send({ t: 'rolling', on: true });
      }
      m.pocket = t.pocket;
      // Bola puesta en un agujero que no había salido = esa es la bola que ha salido.
      // Solo si antes vimos ese agujero vacío y no falta ninguna otra bola (si no, es que se ha movido).
      const now = Date.now();
      const current = s.drawn[s.drawn.length - 1];
      const missing = s.drawn.some((n) => n !== current && !t.occupied.has(n));
      for (let n = 1; n <= 90; n++) {
        if (!t.occupied.has(n)) {
          m.seenEmpty.add(n);
          m.since.delete(n);
          continue;
        }
        if (s.drawn.includes(n) || !m.seenEmpty.has(n)) continue;
        if (!m.since.has(n)) m.since.set(n, now);
        if (!missing && now - m.since.get(n)! > 500) draw(n, 'hueco');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draw],
  );
  useEffect(() => {
    if (!camera || !calib) {
      setTrack(null);
      trackMemo.current = { pocket: false, seenEmpty: new Set(), since: new Map() };
    }
  }, [camera, calib]);

  const cam = useTableCamera({
    on: camera && state.phase !== 'done',
    deviceId: camDevice,
    calib,
    onRead: (n) => draw(n, 'cam'),
    onTrack,
  });

  const players = Object.values(state.players).sort((a, b) => a.joinedAt - b.joinedAt);
  const pr = prizes(state);
  const pending = pendingWins(state).filter((w) => !dismissed.has(`${state.phase}:${w.cardId}`));
  const joinUrl = `${location.origin}${location.pathname}#/j/${code}`;
  const camUrl = `${location.origin}${location.pathname}#/cam/${code}/${adminKey}`;

  // Avisos de la cámara sobre la bandeja.
  const current = state.drawn[state.drawn.length - 1];
  const missing = track ? state.drawn.filter((n) => n !== current && !track.occupied.has(n)) : [];
  // Si una bola se ha salido de su agujero, la bola suelta más cercana es esa: le ponemos su número.
  const shownTrack = useMemo(() => {
    if (!track || !missing.length) return track;
    const left = [...missing];
    const loose = track.loose.map((b) => {
      if (!left.length) return b;
      let bi = 0;
      let bd = Infinity;
      left.forEach((n, i) => {
        const d = Math.hypot(holeXY(n).x - b.x, holeXY(n).y - b.y);
        if (d < bd) [bi, bd] = [i, d];
      });
      return { ...b, n: left.splice(bi, 1)[0] };
    });
    return { ...track, loose };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, missing.join()]);
  const intruders = track ? [...track.occupied].filter((n) => !state.drawn.includes(n)) : [];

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
              track={shownTrack}
              onHole={state.phase === 'done' ? undefined : (n) => draw(n, 'mano')}
            />
            <p className="hint">
              {missing.length > 0
                ? `Falta${missing.length > 1 ? 'n' : ''} en su sitio: ${missing.join(', ')}`
                : intruders.length > 0 && !rolling
                  ? `Hay una bola en el ${intruders.join(', ')} que no ha salido`
                  : rolling
                    ? (() => {
                        const t = [camera && 'enséñale la bola a la cámara', listen && 'cántala', 'toca su agujero'].filter(Boolean) as string[];
                        const txt = t.length > 1 ? `${t.slice(0, -1).join(', ')} o ${t[t.length - 1]}` : t[0];
                        return txt.charAt(0).toUpperCase() + txt.slice(1);
                      })()
                    : lastBall !== null && state.phase !== 'done' && !(track && track.occupied.has(lastBall))
                      ? `Pon el ${lastBall} en el agujero azul`
                      : state.phase === 'done'
                        ? '¡Enhorabuena a los ganadores!'
                        : 'Saca una bola'}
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
            {camera && state.phase !== 'done' && !calibOpen && (
              <CamMini
                video={cam.video}
                ball={cam.seeing.ball || !!track?.pocket}
                label={
                  cam.state === 'error'
                    ? 'Error'
                    : cam.state !== 'ready'
                      ? 'Cargando…'
                      : cam.seeing.n
                        ? `Veo el ${cam.seeing.n}`
                        : calib && cam.hasEmpty
                          ? 'Ajustar'
                          : 'Escanear'
                }
                onTap={() => setCalibOpen(true)}
              />
            )}
            {camera && cam.state === 'error' && <p className="warn">{cam.error}</p>}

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

      {toast && (
        <div key={toast.id} className={`toast${camera && state.phase !== 'done' ? ' toast--cam' : ''}`}>
          <Ball n={toast.n} size={40} />
          <div className="toast__text">
            <b>Ha salido el {toast.n}</b>
            <span>{{ cam: 'Lo ha visto la cámara', voz: 'Te he oído', mano: 'Lo has tocado', hueco: 'La has puesto en su agujero' }[toast.from]}</span>
          </div>
          <button type="button" className="chip" onClick={undoLast}>
            Deshacer
          </button>
        </div>
      )}

      {calibOpen && (
        <CalibrateSheet
          video={cam.video}
          devices={cam.devices}
          deviceId={camDevice}
          onDevice={(id) => {
            setCamDevice(id);
            localStorage.setItem('bingo:camDevice', id);
          }}
          calib={calib}
          track={track}
          onSave={(c) => {
            const withDev = c ? { ...c, deviceId: camDevice } : null;
            saveCalib(withDev);
            setCalib(withDev);
          }}
          onClose={() => {
            setCalibOpen(false);
            if (firstSetup) {
              setFirstSetup(false);
              if (!hasSetup()) {
                savePref('setupSkipped', true);
                setCamera(false);
              }
              setTab('qr');
            }
          }}
          onScan={cam.scanEmpty}
          hasEmpty={cam.hasEmpty}
          first={firstSetup}
        />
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
