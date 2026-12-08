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
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0].transcript;
        setHeard(text);
        if (e.results[i].isFinal) {
          const n = parseSpokenNumber(text);
          if (n !== null) cb.current(n);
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
      rec.onend = null;
      rec.stop();
    };
  }, [on]);

  return { heard, error };
}
