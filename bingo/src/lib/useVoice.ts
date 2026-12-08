import { useEffect, useRef, useState } from 'react';

import { parseSpokenNumber } from './spoken';

// Reconocimiento de voz del navegador (Chrome, Safari en iPhone...).
type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
};

const Recognition: (new () => Rec) | undefined =
  typeof window !== 'undefined'
    ? ((window as unknown as { SpeechRecognition?: new () => Rec }).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => Rec }).webkitSpeechRecognition)
    : undefined;

export const voiceSupported = !!Recognition;

/** Escucha mientras `on` y llama a `onNumber` cuando oye un número de bingo. */
export function useVoice(on: boolean, onNumber: (n: number) => void) {
  const [heard, setHeard] = useState('');
  const [error, setError] = useState('');
  const cb = useRef(onNumber);
  cb.current = onNumber;

  useEffect(() => {
    if (!on || !Recognition) return;
    let stopped = false;
    const rec = new Recognition();
    rec.lang = 'es-ES';
    rec.continuous = true;
    rec.interimResults = true;
    // No esperamos a que el iPhone cierre la frase: en cuanto lo que va oyendo
    // contiene un número y no cambia en un momento, lo damos por bueno.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: number | null = null;
    let last = { n: -1, at: 0 };
    const fire = (n: number) => {
      clearTimeout(timer);
      pending = null;
      if (n === last.n && Date.now() - last.at < 4000) return; // ya lo hemos dicho
      last = { n, at: Date.now() };
      cb.current(n);
    };
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0].transcript;
        setHeard(text);
        const n = parseSpokenNumber(text);
        if (n === null) continue;
        if (e.results[i].isFinal) {
          fire(n);
        } else if (n !== pending) {
          // "setenta" puede convertirse en "setenta y siete": esperamos un pelín.
          pending = n;
          clearTimeout(timer);
          timer = setTimeout(() => fire(n), n % 10 === 0 && n >= 20 ? 550 : 250);
        }
      }
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setError('Sin permiso para el micrófono.');
        stopped = true;
      }
    };
    // El navegador corta la escucha cada poco: la volvemos a encender.
    rec.onend = () => {
      if (!stopped) setTimeout(() => !stopped && tryStart(), 300);
    };
    const tryStart = () => {
      try {
        rec.start();
      } catch {
        /* ya estaba escuchando */
      }
    };
    setError('');
    tryStart();
    return () => {
      stopped = true;
      clearTimeout(timer);
      rec.onend = null;
      rec.stop();
    };
  }, [on]);

  return { heard, error };
}
