import { isValidBall } from './game';

const UNITS: Record<string, number> = {
  cero: 0, uno: 1, un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17,
  dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintiun: 21, veintidos: 22, veintitres: 23,
  veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
};
const TENS: Record<string, number> = {
  treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
};

/**
 * Saca el número de bingo de lo que ha oído el micrófono:
 * "77", "el setenta y siete", "¡sale el 15!", "ochenta y nueve"...
 * Si hay varios, se queda con el último (es el que se acaba de cantar).
 */
export function parseSpokenNumber(text: string): number | null {
  const clean = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

  const found: { at: number; n: number }[] = [];
  for (const m of clean.matchAll(/\d+/g)) {
    const n = Number(m[0]);
    if (isValidBall(n)) found.push({ at: m.index ?? 0, n });
  }

  const words = [...clean.matchAll(/[a-z]+/g)];
  for (let i = 0; i < words.length; i++) {
    const w = words[i][0];
    const at = words[i].index ?? 0;
    if (w in TENS) {
      let n = TENS[w];
      // "setenta y siete"
      if (words[i + 1]?.[0] === 'y' && words[i + 2] && UNITS[words[i + 2][0]] !== undefined && UNITS[words[i + 2][0]] < 10) {
        n += UNITS[words[i + 2][0]];
        i += 2;
      }
      if (isValidBall(n)) found.push({ at, n });
    } else if (w in UNITS && isValidBall(UNITS[w]) && !['un', 'una', 'uno'].includes(w)) {
      // "uno"/"un"/"una" aparecen en frases normales ("una más"), solo los aceptamos solos.
      found.push({ at, n: UNITS[w] });
    } else if (w === 'uno' && words.length <= 3) {
      found.push({ at, n: 1 });
    }
  }
  if (!found.length) return null;
  return found.sort((a, b) => a.at - b.at)[found.length - 1].n;
}
