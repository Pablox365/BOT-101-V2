import { describe, expect, it } from 'vitest';

import {
  cardProblems,
  cardProgress,
  confirmWins,
  drawBall,
  newGame,
  numbersToRows,
  pendingWins,
  prizeEach,
  prizes,
  stableReading,
  undoBall,
  upsertPlayer,
  type Player,
} from '../game';

const card = { id: 'c1', rows: [[1, 12, 23, 45, 67], [5, 18, 30, 52, 80], [9, 27, 38, 61, 90]] };
const card2 = { id: 'c2', rows: [[2, 13, 24, 46, 68], [6, 19, 31, 53, 81], [8, 28, 39, 62, 89]] };
const ana: Player = { id: 'ana', name: 'Ana', cards: [card], joinedAt: 1 };
const juan: Player = { id: 'juan', name: 'Juan', partner: 'Celia', cards: [card2, { ...card, id: 'c3' }], joinedAt: 2 };

const withPlayers = () => upsertPlayer(upsertPlayer(newGame('ABCDE', { price: 2, lineaPct: 30 }), ana), juan);
const drawAll = (ns: number[]) => ns.reduce(drawBall, withPlayers());

describe('premios', () => {
  it('calcula bote, línea y bingo', () => {
    const s = withPlayers();
    expect(prizes(s)).toEqual({ pot: 6, linea: 1.8, bingo: 4.2 });
  });

  it('reparte entre ganadores a la vez', () => {
    let s = drawAll([1, 12, 23, 45, 67]);
    const wins = pendingWins(s);
    expect(wins.map((w) => w.cardId).sort()).toEqual(['c1', 'c3']);
    s = confirmWins(s, wins);
    expect(s.phase).toBe('bingo');
    expect(prizeEach(s, 'linea')).toBe(0.9);
  });
});

describe('juego', () => {
  it('detecta línea y luego bingo', () => {
    let s = drawAll([1, 12, 23, 45]);
    expect(pendingWins(s)).toEqual([]);
    s = drawBall(s, 67);
    s = confirmWins(s, pendingWins(s));
    expect(pendingWins(s)).toEqual([]); // la línea ya no cuenta en fase bingo
    for (const n of [...card.rows[1], ...card.rows[2]]) s = drawBall(s, n);
    const w = pendingWins(s);
    expect(w.every((x) => x.kind === 'bingo')).toBe(true);
    s = confirmWins(s, w);
    expect(s.phase).toBe('done');
  });

  it('no repite bolas y deshacer quita premios', () => {
    let s = drawAll([1, 12, 23, 45, 67]);
    expect(drawBall(s, 67)).toBe(s);
    s = confirmWins(s, pendingWins(s));
    s = undoBall(s);
    expect(s.winners).toEqual([]);
    expect(s.phase).toBe('linea');
    expect(s.drawn).toEqual([1, 12, 23, 45]);
  });

  it('progreso del cartón', () => {
    const p = cardProgress(card, [1, 12, 5]);
    expect(p.rowHits).toEqual([2, 1, 0]);
    expect(p.missingLinea).toBe(3);
  });
});

describe('cartones', () => {
  it('valida', () => {
    expect(cardProblems(card)).toEqual([]);
    expect(cardProblems({ rows: [[1, 1, 2, 3, 4], [5, 6, 7, 8, 9], [10, 11, 12, 13, 95]] }).length).toBe(2);
  });

  it('coloca los números de la foto en filas', () => {
    const found = card.rows.flatMap((row, r) =>
      row.map((value, c) => ({ value, x: c * 100 + (r % 2) * 10, y: 50 + r * 80 + (c % 2) * 6, h: 30 })),
    );
    // desordenados y con un duplicado
    found.reverse().push({ value: 12, x: 105, y: 52, h: 30 });
    expect(numbersToRows(found)).toEqual(card.rows);
  });
});

it('lectura estable de la cámara', () => {
  expect(stableReading([47, null, 47])).toBe(47);
  expect(stableReading([47, 41, null])).toBe(null);
});
