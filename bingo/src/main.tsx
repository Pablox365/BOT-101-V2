import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import './styles.css';

// En iPhone la voz solo suena si antes ha habido un toque: la "despertamos" con el primero.
const unlockSpeech = () => {
  if ('speechSynthesis' in window) {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  }
  window.removeEventListener('touchend', unlockSpeech);
  window.removeEventListener('click', unlockSpeech);
};
window.addEventListener('touchend', unlockSpeech);
window.addEventListener('click', unlockSpeech);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
