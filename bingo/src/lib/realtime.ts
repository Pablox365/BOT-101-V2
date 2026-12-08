import { createClient, type RealtimeChannel } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';

import type { GameState, Player } from './game';

// Solo usamos los canales en vivo (Broadcast) de Supabase: no se guarda nada en
// la base de datos. El dispositivo del administrador tiene el estado de la
// partida y lo reenvía a todos.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? 'https://syfutzwojvqlvditoefr.supabase.co';
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY ?? 'sb_publishable_EqTtnUL20e-_vLVJpOQraQ_ufGtR3ba';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: { params: { eventsPerSecond: 20 } },
});

export type Msg =
  /** Alguien acaba de llegar y pide el estado. */
  | { t: 'hello' }
  /** El administrador manda el estado completo. */
  | { t: 'state'; state: GameState }
  /** Un jugador se apunta o cambia sus cartones. */
  | { t: 'join'; player: Player }
  /** Un jugador se va. */
  | { t: 'leave'; id: string }
  /** El administrador ha soltado una bola y aún no se sabe cuál es. */
  | { t: 'rolling'; on: boolean }
  /** El móvil-cámara ha sacado una bola. */
  | { t: 'ball'; n: number; key: string }
  /** El móvil-cámara deshace la última bola. */
  | { t: 'undo'; key: string };

export type ConnStatus = 'connecting' | 'online' | 'offline';

export function useChannel(code: string, onMsg: (m: Msg) => void, onOnline?: () => void) {
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const chRef = useRef<RealtimeChannel | null>(null);
  const handler = useRef(onMsg);
  const online = useRef(onOnline);
  handler.current = onMsg;
  online.current = onOnline;

  useEffect(() => {
    const ch = supabase.channel(`bingo-${code}`, { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'msg' }, ({ payload }) => handler.current(payload as Msg));
    ch.subscribe((s) => {
      if (s === 'SUBSCRIBED') {
        setStatus('online');
        online.current?.();
      } else if (s === 'CLOSED' || s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') {
        setStatus('offline');
      }
    });
    chRef.current = ch;
    return () => {
      chRef.current = null;
      supabase.removeChannel(ch);
    };
  }, [code]);

  const send = (m: Msg) => {
    const ch = chRef.current;
    if (!ch) return;
    void ch.send({ type: 'broadcast', event: 'msg', payload: m });
  };

  return { status, send };
}
