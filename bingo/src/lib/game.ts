/**
 * Bingo de 90 bolas: cada cartón tiene 3 filas y 9 columnas (una por decena:
 * 1-9, 10-19 ... 80-90). Cada fila tiene los números que traiga el cartón
 * (normalmente 5, pero puede tener hasta 9).
 * Línea = una fila completa. Bingo = el cartón entero.
 *
 * Todo lo de aquí es lógica pura, sin red ni pantalla, para poder probarla.
 */

export const MAX_BALL = 90;

export type Card = {
  id: string;
  /** 3 filas con sus números (1-90), de menor a mayor. */
  rows: number[][];
};

export type Player = {
  id: string;
  name: string;
  /** Si juegan en pareja, el nombre de la otra persona. */
  partner?: string;
  cards: Card[];
  paid?: boolean;
  joinedAt: number;
};

export type Config = {
  /** Precio de cada cartón, en euros. */
  price: number;
  /** Porcentaje del bote para la línea. El resto (hasta 100) es para el bingo. */
  lineaPct: number;
};

export type Phase = 'lobby' | 'linea' | 'bingo' | 'done';

export type Win = {
  playerId: string;
  cardId: string;
  kind: 'linea' | 'bingo';
  /** Cuántas bolas habían salido cuando se consiguió. */
  atBall: number;
};

export type GameState = {
  code: string;
  createdAt: number;
  config: Config;
  phase: Phase;
  drawn: number[];
  players: Record<string, Player>;
  /** Ganadores ya confirmados por el administrador. */
  winners: Win[];
  /** Se incrementa en cada cambio, para quedarnos siempre con el estado más nuevo. */
  rev: number;
};

export function newGame(code: string, config: Config = { price: 1, lineaPct: 30 }): GameState {
  return { code, createdAt: Date.now(), config, phase: 'lobby', drawn: [], players: {}, winners: [], rev: 1 };
}

/** Columna del cartón (0-8) que le toca a cada número: 1-9, 10-19 ... 80-90. */
export const columnOf = (n: number) => Math.min(8, Math.floor(n / 10));

export const isValidBall = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_BALL;

/** Problemas de un cartón; vacío si está bien. */
export function cardProblems(card: Pick<Card, 'rows'>): string[] {
  const problems: string[] = [];
  if (card.rows.length !== 3) problems.push('Un cartón tiene 3 filas.');
  card.rows.forEach((row, i) => {
    if (row.length === 0) problems.push(`La fila ${i + 1} está vacía.`);
    if (row.length > 9) problems.push(`La fila ${i + 1} tiene más de 9 números.`);
    for (const n of row) if (!isValidBall(n)) problems.push(`El ${n} no es un número de bingo (1-90).`);
  });
  const all = card.rows.flat();
  const dupes = all.filter((n, i) => all.indexOf(n) !== i);
  if (dupes.length) problems.push(`Repetido: ${[...new Set(dupes)].join(', ')}.`);
  return problems;
}

export type CardProgress = {
  /** Cuántos números de cada fila han salido. */
  rowHits: number[];
  hits: number;
  hasLinea: boolean;
  hasBingo: boolean;
  /** Lo que le falta para la línea más cercana / para bingo. */
  missingLinea: number;
  missingBingo: number;
};

export function cardProgress(card: Card, drawn: Iterable<number>): CardProgress {
  const set = drawn instanceof Set ? (drawn as Set<number>) : new Set(drawn);
  const rowHits = card.rows.map((row) => row.filter((n) => set.has(n)).length);
  const hits = rowHits.reduce((a, b) => a + b, 0);
  const total = card.rows.reduce((a, r) => a + r.length, 0);
  const missingLinea = Math.min(...card.rows.map((r, i) => r.length - rowHits[i]));
  return {
    rowHits,
    hits,
    hasLinea: missingLinea === 0,
    hasBingo: hits === total && total > 0,
    missingLinea,
    missingBingo: total - hits,
  };
}

export const totalCards = (s: GameState) => Object.values(s.players).reduce((a, p) => a + p.cards.length, 0);

export function pot(s: GameState): number {
  return round2(totalCards(s) * s.config.price);
}

export function prizes(s: GameState): { linea: number; bingo: number; pot: number } {
  const total = pot(s);
  const linea = round2((total * s.config.lineaPct) / 100);
  return { pot: total, linea, bingo: round2(total - linea) };
}

/** Lo que se lleva cada ganador (si cantan a la vez, se reparte). */
export function prizeEach(s: GameState, kind: 'linea' | 'bingo'): number {
  const p = prizes(s)[kind];
  const n = new Set(s.winners.filter((w) => w.kind === kind).map((w) => w.playerId)).size || 1;
  return round2(p / n);
}

export const playerBet = (s: GameState, p: Player) => round2(p.cards.length * s.config.price);

/**
 * Cartones que tienen ahora mismo el premio que se está jugando y que aún no
 * se han confirmado. El administrador los ve y los confirma.
 */
export function pendingWins(s: GameState): Win[] {
  if (s.phase !== 'linea' && s.phase !== 'bingo') return [];
  const kind = s.phase;
  const drawn = new Set(s.drawn);
  const out: Win[] = [];
  for (const p of Object.values(s.players)) {
    for (const c of p.cards) {
      const prog = cardProgress(c, drawn);
      const has = kind === 'linea' ? prog.hasLinea : prog.hasBingo;
      if (has && !s.winners.some((w) => w.cardId === c.id && w.kind === kind)) {
        out.push({ playerId: p.id, cardId: c.id, kind, atBall: s.drawn.length });
      }
    }
  }
  return out;
}

/** Confirma los ganadores del premio actual y pasa a la siguiente fase. */
export function confirmWins(s: GameState, wins: Win[]): GameState {
  if (!wins.length) return s;
  const kind = wins[0].kind;
  return bump({
    ...s,
    winners: [...s.winners, ...wins],
    phase: kind === 'linea' ? 'bingo' : 'done',
  });
}

export function drawBall(s: GameState, n: number): GameState {
  if (!isValidBall(n) || s.drawn.includes(n) || s.phase === 'done') return s;
  return bump({ ...s, phase: s.phase === 'lobby' ? 'linea' : s.phase, drawn: [...s.drawn, n] });
}

export function undoBall(s: GameState): GameState {
  if (!s.drawn.length) return s;
  const drawn = s.drawn.slice(0, -1);
  // Si deshacemos una bola, quitamos los premios conseguidos con ella.
  const winners = s.winners.filter((w) => w.atBall <= drawn.length);
  const phase: Phase = winners.some((w) => w.kind === 'bingo')
    ? 'done'
    : winners.some((w) => w.kind === 'linea')
      ? 'bingo'
      : drawn.length
        ? 'linea'
        : 'lobby';
  return bump({ ...s, drawn, winners, phase });
}

export function upsertPlayer(s: GameState, p: Player): GameState {
  const prev = s.players[p.id];
  const next: Player = { ...p, paid: prev?.paid ?? false, joinedAt: prev?.joinedAt ?? p.joinedAt };
  if (prev && JSON.stringify(prev) === JSON.stringify(next)) return s;
  return bump({ ...s, players: { ...s.players, [p.id]: next } });
}

export function removePlayer(s: GameState, id: string): GameState {
  const players = { ...s.players };
  delete players[id];
  return bump({ ...s, players, winners: s.winners.filter((w) => w.playerId !== id) });
}

export function setPaid(s: GameState, id: string, paid: boolean): GameState {
  const p = s.players[id];
  if (!p) return s;
  return bump({ ...s, players: { ...s.players, [id]: { ...p, paid } } });
}

export function setConfig(s: GameState, config: Config): GameState {
  return bump({ ...s, config });
}

/** Nueva partida con los mismos jugadores y cartones. */
export function restart(s: GameState): GameState {
  return bump({ ...s, drawn: [], winners: [], phase: 'lobby' });
}

function bump(s: GameState): GameState {
  return { ...s, rev: s.rev + 1 };
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

export const euros = (n: number) =>
  n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: n % 1 ? 2 : 0 });

export function displayName(p: Pick<Player, 'name' | 'partner'>) {
  return p.partner ? `${p.name} y ${p.partner}` : p.name;
}

/** Código corto y fácil de dictar (sin 0/O ni 1/I). */
export function makeCode(len = 5): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const rnd = crypto.getRandomValues(new Uint32Array(len));
  for (let i = 0; i < len; i++) out += abc[rnd[i] % abc.length];
  return out;
}

export const makeId = () => crypto.randomUUID();

// ---------------------------------------------------------------------------
// Leer un cartón a partir de lo que ha reconocido el OCR.

export type OcrNumber = { value: number; x: number; y: number; h: number };

/**
 * Coloca los números reconocidos en una foto en 3 filas.
 * Usa la posición vertical para separar las filas (los dos saltos más grandes)
 * y la horizontal para ordenarlos. Lo que no cuadre lo corrige la persona.
 */
export function numbersToRows(found: OcrNumber[]): number[][] {
  // Un mismo número leído dos veces (p. ej. con dos lecturas de la imagen): nos quedamos con uno.
  const unique: OcrNumber[] = [];
  for (const f of found) {
    if (!isValidBall(f.value)) continue;
    if (unique.some((u) => u.value === f.value)) continue;
    unique.push(f);
  }
  if (!unique.length) return [[], [], []];
  const byY = [...unique].sort((a, b) => a.y - b.y);

  let groups: OcrNumber[][];
  if (byY.length < 3) {
    groups = [byY, [], []];
  } else {
    const gaps = byY.slice(1).map((n, i) => ({ i: i + 1, gap: n.y - byY[i].y }));
    const cuts = [...gaps]
      .sort((a, b) => b.gap - a.gap)
      .slice(0, 2)
      .map((g) => g.i)
      .sort((a, b) => a - b);
    // Solo cortamos si el salto es claramente mayor que la altura de un número.
    const medianH = median(byY.map((n) => n.h)) || 1;
    const real = cuts.filter((c) => byY[c].y - byY[c - 1].y > medianH * 0.6);
    const bounds = [0, ...real, byY.length];
    groups = [];
    for (let i = 0; i < bounds.length - 1; i++) groups.push(byY.slice(bounds[i], bounds[i + 1]));
    while (groups.length < 3) groups.push([]);
  }

  return groups.slice(0, 3).map((g) =>
    g
      .sort((a, b) => a.x - b.x)
      .slice(0, 9)
      .map((n) => n.value),
  );
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Lectura estable de la bola: el mismo número en `need` de las últimas `window` lecturas. */
export function stableReading(history: (number | null)[], need = 2, window = 3): number | null {
  const recent = history.slice(-window).filter((n): n is number => n !== null);
  const counts = new Map<number, number>();
  for (const n of recent) counts.set(n, (counts.get(n) ?? 0) + 1);
  let best: number | null = null;
  let bestCount = 0;
  for (const [n, c] of counts) if (c > bestCount) [best, bestCount] = [n, c];
  return bestCount >= need ? best : null;
}
