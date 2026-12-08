import type { GameState, Player } from './game';

// Lo que guarda cada móvil para no perder nada si se recarga la página.

export type AdminSave = { key: string; state: GameState };

const get = <T,>(k: string): T | null => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
};
const set = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* sin espacio: seguimos sin guardar */
  }
};

export const loadAdmin = (code: string) => get<AdminSave>(`bingo:admin:${code}`);
export const saveAdmin = (code: string, s: AdminSave) => {
  set(`bingo:admin:${code}`, s);
  set('bingo:lastAdmin', code);
};
export const lastAdminCode = () => get<string>('bingo:lastAdmin');

export const loadPlayer = (code: string) => get<Player>(`bingo:player:${code}`);
export const savePlayer = (code: string, p: Player) => {
  set(`bingo:player:${code}`, p);
  set('bingo:lastPlayer', code);
};
export const clearPlayer = (code: string) => localStorage.removeItem(`bingo:player:${code}`);
export const lastPlayerCode = () => get<string>('bingo:lastPlayer');

export const loadPref = (k: string, def: boolean) => get<boolean>(`bingo:pref:${k}`) ?? def;
export const savePref = (k: string, v: boolean) => set(`bingo:pref:${k}`, v);

/** Canta el número en voz alta. */
export function sayNumber(n: number) {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(String(n));
  u.lang = 'es-ES';
  u.rate = 0.9;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith('es'));
  if (voice) u.voice = voice;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

export const vibrate = (ms: number | number[]) => navigator.vibrate?.(ms);
