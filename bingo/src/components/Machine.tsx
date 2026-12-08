import { memo, useMemo } from 'react';

import { MAX_BALL } from '../lib/game';

/**
 * Dibujo del bingo de plástico de casa: la cúpula con las bolas, el triángulo
 * naranja, el canal del centro y la bandeja roja de 9 filas x 10 agujeros
 * (1-5 a la izquierda del canal, 6-10 a la derecha).
 *
 * - `rolling`: la bola está bajando por el canal / esperando abajo con un "?".
 * - La última bola sacada espera abajo con su número y su agujero se ilumina
 *   en azul, para saber dónde ponerla.
 */

const COL_X = [62, 91, 120, 149, 178, 222, 251, 280, 309, 338];
const ROW_Y0 = 252;
const ROW_STEP = 29.5;
const POCKET = { x: 200, y: 520 };

export const holeXY = (n: number) => ({ x: COL_X[(n - 1) % 10], y: ROW_Y0 + Math.floor((n - 1) / 10) * ROW_STEP });

function domeBalls(count: number) {
  // Posiciones fijas (pseudoaleatorias) dentro de la cúpula, de abajo arriba.
  const out: { x: number; y: number }[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; out.length < count && i < 2000; i++) {
    const x = 140 + rnd() * 120;
    const y = 150 - Math.sqrt(rnd()) * 85;
    if ((x - 200) ** 2 + (y - 92) ** 2 > 64 ** 2) continue;
    if (out.some((b) => (b.x - x) ** 2 + (b.y - y) ** 2 < 150)) continue;
    out.push({ x, y });
  }
  return out.sort((a, b) => b.y - a.y);
}

type Props = { drawn: number[]; rolling?: boolean; rollId?: number; onHole?: (n: number) => void };

export const Machine = memo(function Machine({ drawn, rolling = false, rollId = 0, onHole }: Props) {
  const set = new Set(drawn);
  const current = drawn[drawn.length - 1] ?? null;
  const remaining = MAX_BALL - drawn.length;
  const balls = useMemo(() => domeBalls(Math.ceil((remaining / MAX_BALL) * 42)), [remaining]);

  return (
    <svg className="machine" viewBox="0 0 400 560" role="img" aria-label="Bingo">
      <defs>
        <radialGradient id="mBall" cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.7" stopColor="#e8ebf0" />
          <stop offset="1" stopColor="#b7bdc8" />
        </radialGradient>
        <radialGradient id="mHole" cx="50%" cy="40%" r="60%">
          <stop offset="0" stopColor="#6d0614" />
          <stop offset="1" stopColor="#a10d23" />
        </radialGradient>
        <linearGradient id="mBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fbf3df" />
          <stop offset="1" stopColor="#eadbb8" />
        </linearGradient>
        <radialGradient id="mDome" cx="40%" cy="30%" r="80%">
          <stop offset="0" stopColor="rgba(255,255,255,0.55)" />
          <stop offset="1" stopColor="rgba(160,180,220,0.25)" />
        </radialGradient>
      </defs>

      {/* Cuerpo */}
      <path
        d="M112,40 Q112,8 145,8 H255 Q288,8 288,40 V168 Q288,198 330,212 Q382,230 382,280 V512 Q382,550 345,550 H55 Q18,550 18,512 V280 Q18,230 70,212 Q112,198 112,168 Z"
        fill="url(#mBody)"
        stroke="#d6c39a"
        strokeWidth="2"
      />

      {/* Cúpula con las bolas que quedan */}
      <circle cx="200" cy="92" r="72" fill="#e9e2cf" stroke="#cdbf9c" strokeWidth="3" />
      <ellipse cx="200" cy="128" rx="34" ry="12" fill="#3fa34d" opacity="0.8" />
      {balls.map((b, i) => (
        <circle key={i} cx={b.x} cy={b.y} r="7" fill="url(#mBall)" stroke="#9aa3b1" strokeWidth="0.6" />
      ))}
      <circle cx="200" cy="92" r="68" fill="url(#mDome)" stroke="rgba(120,140,190,0.6)" strokeWidth="2" />
      <ellipse cx="178" cy="62" rx="22" ry="12" fill="rgba(255,255,255,0.45)" transform="rotate(-25 178 62)" />

      {/* Triángulo naranja y salida */}
      <path d="M178,172 H222 L200,194 Z" fill="#ffa21a" stroke="#e0860a" strokeWidth="2" strokeLinejoin="round" />
      <rect x="191" y="200" width="18" height="24" rx="9" fill="#f08a00" />

      {/* Bandeja roja */}
      <rect x="40" y="226" width="320" height="306" rx="8" fill="#c8102e" />
      <rect x="40" y="226" width="320" height="306" rx="8" fill="none" stroke="#8e0a1f" strokeWidth="2" />
      <rect x="193" y="226" width="14" height="272" rx="7" fill="#8e0a1f" />
      <rect x="172" y="512" width="56" height="30" rx="4" fill="#a50d25" stroke="#8e0a1f" strokeWidth="2" />

      {Array.from({ length: MAX_BALL }, (_, i) => i + 1).map((n) => {
        const { x, y } = holeXY(n);
        const isCurrent = n === current && !rolling;
        const placed = set.has(n) && !isCurrent;
        return (
          <g key={n} onClick={onHole ? () => onHole(n) : undefined} style={onHole ? { cursor: 'pointer' } : undefined}>
            <text x={x - 9} y={y - 12} className="machine__label">
              {n}
            </text>
            <circle cx={x} cy={y} r="10" fill="url(#mHole)" />
            {placed && (
              <g>
                <circle cx={x} cy={y} r="9.5" fill="url(#mBall)" stroke="#8c94a3" strokeWidth="0.6" />
                <text x={x} y={y + 3.2} className="machine__ballnum">
                  {n}
                </text>
              </g>
            )}
            {isCurrent && (
              <g className="machine__target">
                <circle cx={x} cy={y} r="15" className="machine__glow" />
                <circle cx={x} cy={y} r="11" fill="#2f8cff" stroke="#bfe0ff" strokeWidth="2" />
                <text x={x} y={y + 3.6} className="machine__ballnum machine__ballnum--blue">
                  {n}
                </text>
              </g>
            )}
          </g>
        );
      })}

      {/* La bola que acaba de salir */}
      {rolling ? (
        <g key={`roll-${rollId}`} className="machine__rolling">
          <circle r="15" fill="url(#mBall)" stroke="#8c94a3" />
          <text y="6" className="machine__q">
            ?
          </text>
        </g>
      ) : (
        current !== null && (
          <g key={`ball-${current}`} className="machine__landed" transform={`translate(${POCKET.x} ${POCKET.y})`}>
            <circle r="17" fill="url(#mBall)" stroke="#2f8cff" strokeWidth="3" />
            <text y="6" className="machine__pocketnum">
              {current}
            </text>
          </g>
        )
      )}
    </svg>
  );
});
