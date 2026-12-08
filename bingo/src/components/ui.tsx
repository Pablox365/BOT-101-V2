import QRCode from 'qrcode';
import { useEffect, useState, type ReactNode } from 'react';

import { cardProgress, MAX_BALL, type Card } from '../lib/game';
import type { ConnStatus } from '../lib/realtime';

/** Color de la bola según su decena, como en las bolas de verdad. */
export function ballHue(n: number) {
  const hues = [350, 25, 45, 140, 190, 215, 265, 300, 330, 10];
  return hues[Math.min(9, Math.floor(n / 10))];
}

export function Ball({ n, size = 64, fresh = false }: { n: number | null; size?: number; fresh?: boolean }) {
  if (n === null) {
    return (
      <div className="ball ball--empty" style={{ width: size, height: size, fontSize: size * 0.32 }}>
        ?
      </div>
    );
  }
  return (
    <div
      key={fresh ? n : undefined}
      className={`ball${fresh ? ' ball--fresh' : ''}`}
      style={{ width: size, height: size, ['--h' as string]: ballHue(n) }}
    >
      <span className="ball__face" style={{ fontSize: size * 0.36 }}>
        {n}
      </span>
    </div>
  );
}

export function LastBalls({ drawn, count = 5 }: { drawn: number[]; count?: number }) {
  const last = drawn.slice(-count - 1, -1).reverse();
  if (!last.length) return null;
  return (
    <div className="last">
      {last.map((n) => (
        <Ball key={n} n={n} size={40} />
      ))}
    </div>
  );
}

export function Board({ drawn, onPick, mine }: { drawn: number[]; onPick?: (n: number) => void; mine?: Set<number> }) {
  const set = new Set(drawn);
  const last = drawn[drawn.length - 1];
  return (
    <div className="board">
      {Array.from({ length: MAX_BALL }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          className={`board__n${set.has(n) ? ' on' : ''}${n === last ? ' last' : ''}${mine?.has(n) ? ' mine' : ''}`}
          onClick={onPick ? () => onPick(n) : undefined}
          disabled={!onPick}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

export function CardView({ card, drawn, index, label }: { card: Card; drawn: number[]; index: number; label?: string }) {
  const set = new Set(drawn);
  const prog = cardProgress(card, set);
  const last = drawn[drawn.length - 1];
  return (
    <div className={`card${prog.hasBingo ? ' card--bingo' : prog.hasLinea ? ' card--linea' : ''}`}>
      <div className="card__head">
        <span>{label ?? `Cartón ${index + 1}`}</span>
        <span className="card__status">
          {prog.hasBingo
            ? '¡BINGO!'
            : prog.hasLinea
              ? `¡Línea! · faltan ${prog.missingBingo} para bingo`
              : prog.missingLinea <= 2
                ? `¡Te ${prog.missingLinea === 1 ? 'falta 1' : 'faltan 2'} para línea!`
                : `${prog.hits}/15`}
        </span>
      </div>
      {card.rows.map((row, r) => (
        <div key={r} className={`card__row${prog.rowHits[r] === row.length ? ' full' : ''}`}>
          {row.map((n) => (
            <span key={n} className={`card__n${set.has(n) ? ' on' : ''}${n === last ? ' last' : ''}`}>
              {n}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

export function Qr({ text, size = 240 }: { text: string; size?: number }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: size * 2, color: { dark: '#1a0b3b', light: '#ffffff' } }).then(setSrc);
  }, [text, size]);
  return src ? <img className="qr" src={src} width={size} height={size} alt="Código QR para unirse" /> : null;
}

export function Conn({ status }: { status: ConnStatus }) {
  const label = { connecting: 'Conectando…', online: 'En directo', offline: 'Sin conexión' }[status];
  return (
    <span className={`conn conn--${status}`}>
      <i /> {label}
    </span>
  );
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="section">
      <div className="section__head">
        <h2>{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Stepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="stepper">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min}>
        −
      </button>
      <span>{value}</span>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max}>
        +
      </button>
    </div>
  );
}
