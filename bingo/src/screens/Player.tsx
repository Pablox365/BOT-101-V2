import { IconBack, IconEdit, IconSound } from '../components/icons';
import { useCallback, useEffect, useRef, useState } from 'react';

import { CardEditor } from '../components/CardEditor';
import { Ball, Board, CardView, Conn, LastBalls, Section, Stepper } from '../components/ui';
import {
  cardProgress,
  displayName,
  euros,
  makeId,
  playerBet,
  prizeEach,
  prizes,
  type Card,
  type GameState,
  type Player as P,
} from '../lib/game';
import { clearPlayer, loadPlayer, loadPref, savePlayer, savePref, sayNumber, vibrate } from '../lib/local';
import { useChannel, type Msg } from '../lib/realtime';
import { Winners } from './Admin';

type Step = { s: 'name' } | { s: 'count' } | { s: 'card'; i: number } | { s: 'summary' };

export function Player({ code }: { code: string }) {
  const [me, setMe] = useState<P | null>(() => loadPlayer(code));
  const [game, setGame] = useState<GameState | null>(null);
  const [rolling, setRolling] = useState(false);
  const meRef = useRef(me);
  meRef.current = me;

  const onMsg = useCallback((m: Msg) => {
    if (m.t === 'rolling') {
      setRolling(!!m.on);
      return;
    }
    if (m.t !== 'state' || !m.state || m.state.code !== code) return;
    setGame((prev) => {
      if (prev && prev.createdAt === m.state.createdAt && prev.rev > m.state.rev) return prev;
      if (prev && m.state.drawn.length !== prev.drawn.length) setRolling(false);
      return m.state;
    });
  }, [code]);

  const { status, send } = useChannel(code, onMsg, () => {
    send({ t: 'hello' });
    if (meRef.current) send({ t: 'join', player: meRef.current });
  });

  // Si el administrador no nos tiene (o tiene otros cartones), nos volvemos a apuntar.
  useEffect(() => {
    if (!game || !me) return;
    const theirs = game.players[me.id];
    if (!theirs || JSON.stringify(theirs.cards) !== JSON.stringify(me.cards) || theirs.name !== me.name || theirs.partner !== me.partner) {
      send({ t: 'join', player: me });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.rev, me]);

  // Si en 6 s no ha contestado nadie, volvemos a preguntar.
  useEffect(() => {
    if (game || status !== 'online') return;
    const t = setInterval(() => send({ t: 'hello' }), 6000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, status]);

  const save = (p: P | null) => {
    if (p) {
      savePlayer(code, p);
      send({ t: 'join', player: p });
    } else {
      if (meRef.current) send({ t: 'leave', id: meRef.current.id });
      clearPlayer(code);
    }
    setMe(p);
  };

  if (!me) return <Onboarding code={code} game={game} status={status} onDone={save} />;
  return <Playing code={code} me={me} game={game} status={status} rolling={rolling} onEdit={save} />;
}

function Onboarding({
  code,
  game,
  status,
  onDone,
  initial,
  onCancel,
}: {
  code: string;
  game: GameState | null;
  status: ReturnType<typeof useChannel>['status'];
  onDone: (p: P) => void;
  initial?: P;
  onCancel?: () => void;
}) {
  const [step, setStep] = useState<Step>(initial ? { s: 'count' } : { s: 'name' });
  const [name, setName] = useState(initial?.name ?? '');
  const [pair, setPair] = useState(!!initial?.partner);
  const [partner, setPartner] = useState(initial?.partner ?? '');
  const [count, setCount] = useState(initial?.cards.length || 1);
  const [cards, setCards] = useState<Card[]>(initial?.cards ?? []);

  const price = game?.config.price ?? 0;
  const draft: P = {
    id: initial?.id ?? makeId(),
    name: name.trim(),
    partner: pair && partner.trim() ? partner.trim() : undefined,
    cards: cards.slice(0, count),
    joinedAt: initial?.joinedAt ?? Date.now(),
  };
  const idRef = useRef(draft.id);
  draft.id = idRef.current;

  return (
    <div className="screen">
      <header className="nav">
        <a href="#/" className="nav__btn" aria-label="Inicio">
          <IconBack />
        </a>
        <div className="nav__title">
          <span className="nav__code">{code}</span>
          <Conn status={game ? status : status === 'online' ? 'connecting' : status} />
        </div>
        <span />
      </header>

      {!game && status === 'online' && (
        <p className="muted small center-text">Buscando la partida… (el móvil del que saca las bolas tiene que tener la app abierta)</p>
      )}

      {step.s === 'name' && (
        <div className="panel">
          <h2>¿Cómo te llamas?</h2>
          <input className="text-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Tu nombre" autoFocus maxLength={30} />
          <label className="toggle">
            <input type="checkbox" checked={pair} onChange={(e) => setPair(e.target.checked)} />
            <span>Jugamos en pareja</span>
          </label>
          {pair && (
            <input
              className="text-input"
              value={partner}
              onChange={(e) => setPartner(e.target.value)}
              placeholder="Nombre de tu pareja"
              maxLength={30}
            />
          )}
          <button
            type="button"
            className="btn btn--big btn--gold"
            disabled={!name.trim() || (pair && !partner.trim())}
            onClick={() => setStep({ s: 'count' })}
          >
            Siguiente →
          </button>
        </div>
      )}

      {step.s === 'count' && (
        <div className="panel">
          <h2>¿Cuántos cartones {pair ? 'tenéis' : 'tienes'}?</h2>
          <Stepper value={count} min={1} max={12} onChange={setCount} />
          {game && (
            <p className="muted center-text">
              {count} × {euros(price)} = <b>{euros(count * price)}</b>
            </p>
          )}
          <div className="row row--end">
            {!initial && (
              <button type="button" className="btn btn--ghost" onClick={() => setStep({ s: 'name' })}>
                Atrás
              </button>
            )}
            {initial && onCancel && (
              <button type="button" className="btn btn--ghost" onClick={onCancel}>
                Cancelar
              </button>
            )}
            <button type="button" className="btn btn--gold" onClick={() => setStep({ s: 'card', i: 0 })}>
              Hacer fotos →
            </button>
          </div>
        </div>
      )}

      {step.s === 'card' && (
        <div className="panel">
          <CardEditor
            key={step.i}
            index={step.i}
            total={count}
            initial={cards[step.i]?.rows}
            onBack={() => setStep(step.i === 0 ? { s: 'count' } : { s: 'card', i: step.i - 1 })}
            onDone={(rows) => {
              const next = [...cards];
              next[step.i] = { id: cards[step.i]?.id ?? makeId(), rows };
              setCards(next);
              setStep(step.i + 1 < count ? { s: 'card', i: step.i + 1 } : { s: 'summary' });
            }}
          />
        </div>
      )}

      {step.s === 'summary' && (
        <div className="panel">
          <h2>¡{pair ? 'Listos' : 'Listo'}, {displayName(draft)}!</h2>
          {game ? (
            <BetBox game={{ ...game, players: { ...game.players, [draft.id]: draft } }} me={draft} />
          ) : (
            <p className="muted">En cuanto conecte con la partida verás cuánto se apuesta y cuánto se gana.</p>
          )}
          <div className="mini-cards">
            {draft.cards.map((c, i) => (
              <CardView key={c.id} card={c} drawn={[]} index={i} />
            ))}
          </div>
          <div className="row row--end">
            <button type="button" className="btn btn--ghost" onClick={() => setStep({ s: 'card', i: count - 1 })}>
              Atrás
            </button>
            <button type="button" className="btn btn--big btn--gold" onClick={() => onDone(draft)}>
              ¡A jugar!
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function BetBox({ game, me }: { game: GameState; me: P }) {
  const pr = prizes(game);
  return (
    <div className="bet">
      <div className="bet__mine">
        <span>{me.partner ? 'Apostáis' : 'Apuestas'}</span>
        <b>{euros(playerBet(game, me))}</b>
        <small>
          {me.cards.length} {me.cards.length === 1 ? 'cartón' : 'cartones'} × {euros(game.config.price)}
        </small>
      </div>
      <div className="bet__win">
        <div>
          <span>Si cantas línea</span>
          <b>{euros(pr.linea)}</b>
        </div>
        <div>
          <span>Si cantas bingo</span>
          <b>{euros(pr.bingo)}</b>
        </div>
      </div>
      <small className="muted">
        Bote: {euros(pr.pot)} entre {Object.keys(game.players).length} {Object.keys(game.players).length === 1 ? 'jugador' : 'jugadores'}. Sube si
        se apunta más gente. Si cantáis dos a la vez, se reparte.
      </small>
    </div>
  );
}

function Playing({
  code,
  me,
  game,
  status,
  rolling,
  onEdit,
}: {
  code: string;
  me: P;
  game: GameState | null;
  status: ReturnType<typeof useChannel>['status'];
  rolling: boolean;
  onEdit: (p: P | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [showBoard, setShowBoard] = useState(false);
  const [sound, setSound] = useState(() => loadPref('sound', true));
  const drawn = game?.drawn ?? [];
  const last = drawn[drawn.length - 1] ?? null;
  const mine = new Set(me.cards.flatMap((c) => c.rows.flat()));

  // Cantar cada bola nueva y vibrar si la tengo.
  const prev = useRef<number | null>(null);
  useEffect(() => {
    if (last !== null && prev.current !== null && last !== prev.current) {
      if (sound) sayNumber(last);
      vibrate(mine.has(last) ? [80, 60, 80] : 40);
    }
    prev.current = last;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last]);

  if (editing) {
    return (
      <Onboarding
        code={code}
        game={game}
        status={status}
        initial={me}
        onCancel={() => setEditing(false)}
        onDone={(p) => {
          onEdit(p);
          setEditing(false);
        }}
      />
    );
  }

  const progress = me.cards.map((c) => cardProgress(c, drawn));
  const playing = game?.phase === 'linea' || game?.phase === 'bingo';
  const gotIt = playing && progress.some((p) => (game!.phase === 'linea' ? p.hasLinea : p.hasBingo));
  const iWon = game?.winners.filter((w) => w.playerId === me.id) ?? [];
  const lastHit = last !== null && mine.has(last);

  return (
    <div className="screen">
      <header className="nav">
        <a href="#/" className="nav__btn" aria-label="Inicio">
          <IconBack />
        </a>
        <div className="nav__title">
          <span className="nav__code">{displayName(me)}</span>
          <Conn status={game ? status : 'connecting'} />
        </div>
        <button
          type="button"
          className="nav__btn"
          aria-label={sound ? 'Silenciar' : 'Activar voz'}
          onClick={() => {
            setSound(!sound);
            savePref('sound', !sound);
            if (!sound) sayNumber(last ?? 1);
          }}
        >
          <IconSound on={sound} />
        </button>
      </header>

      {!game && <p className="muted small center-text">Conectando con la partida {code}…</p>}

      {gotIt && (
        <div className="shout">
          <div className="shout__big">¡{game!.phase === 'linea' ? 'LÍNEA' : 'BINGO'}!</div>
          <div>¡Grítalo! El que saca las bolas lo está viendo.</div>
        </div>
      )}

      {iWon.length > 0 && game && (
        <div className="shout shout--won">
          {iWon.some((w) => w.kind === 'bingo') ? '¡Has ganado el bingo!' : '¡Has ganado la línea!'}{' '}
          {euros(iWon.reduce((a, w) => a + prizeEach(game, w.kind), 0))}
        </div>
      )}

      <div className={`stage${lastHit && !rolling ? ' stage--hit' : ''}`}>
        <div className="stage__phase">
          {game
            ? {
                lobby: 'Esperando la primera bola',
                linea: 'Se juega la LÍNEA',
                bingo: 'Se juega el BINGO',
                done: '¡Partida terminada!',
              }[game.phase]
            : '…'}
        </div>
        {rolling ? (
          <>
            <div className="rolling-ball">
              <Ball n={null} size={150} />
            </div>
            <div className="stage__hit stage__hit--wait">¡Sale bola!</div>
          </>
        ) : (
          <>
            <Ball n={last} size={150} fresh />
            {lastHit && <div className="stage__hit">¡Lo tienes!</div>}
          </>
        )}
        <LastBalls drawn={rolling ? [...drawn, -1] : drawn} />
        <div className="stage__count">{drawn.length} / 90 bolas</div>
      </div>

      {game && <Winners state={game} />}

      <Section title={me.cards.length === 1 ? 'Tu cartón' : 'Tus cartones'}>
        <div className="cards">
          {me.cards.map((c, i) => (
            <CardView key={c.id} card={c} drawn={drawn} index={i} />
          ))}
        </div>
      </Section>

      {game && (
        <Section title="Dinero">
          <BetBox game={game} me={game.players[me.id] ?? me} />
        </Section>
      )}

      <Section
        title="Todas las bolas"
        right={
          <button type="button" className="btn btn--small btn--ghost" onClick={() => setShowBoard(!showBoard)}>
            {showBoard ? 'Ocultar' : 'Ver'}
          </button>
        }
      >
        {showBoard && <Board drawn={drawn} mine={mine} />}
      </Section>

      <div className="row row--center">
        <button type="button" className="btn btn--ghost btn--small" onClick={() => setEditing(true)}>
          <IconEdit /> Cambiar cartones
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--small"
          onClick={() => {
            if (confirm('¿Salir de la partida? Se borrarán tus cartones de este móvil.')) {
              onEdit(null);
              location.hash = '#/';
            }
          }}
        >
          Salir
        </button>
      </div>
    </div>
  );
}
