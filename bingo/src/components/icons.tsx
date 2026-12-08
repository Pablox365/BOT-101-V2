import type { ReactNode, SVGProps } from 'react';

// Iconos de línea, en blanco y negro (heredan el color del texto).

const I = ({ children, ...p }: SVGProps<SVGSVGElement> & { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden {...p}>
    {children}
  </svg>
);

export const IconBack = () => (
  <I>
    <path d="M15 18l-6-6 6-6" />
  </I>
);
export const IconSound = ({ on }: { on: boolean }) => (
  <I>
    <path d="M11 5L6 9H3v6h3l5 4V5z" />
    {on ? <path d="M15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" /> : <path d="M22 9l-6 6M16 9l6 6" />}
  </I>
);
export const IconBall = () => (
  <I>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="4" />
  </I>
);
export const IconUsers = () => (
  <I>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20a6.5 6.5 0 0113 0" />
    <path d="M16 4.6a3.5 3.5 0 010 6.8M18 14a6.5 6.5 0 013.5 6" />
  </I>
);
export const IconQr = () => (
  <I>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <path d="M14 14h3v3M21 14v.01M14 21h.01M17 21h4v-4" />
  </I>
);
export const IconCamera = () => (
  <I>
    <path d="M4 8h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z" />
    <circle cx="12" cy="13.5" r="3.5" />
  </I>
);
export const IconMic = () => (
  <I>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0014 0M12 18v3" />
  </I>
);
export const IconUndo = () => (
  <I>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10a6 6 0 010 12h-3" />
  </I>
);
export const IconShare = () => (
  <I>
    <path d="M12 3v13M7 8l5-5 5 5" />
    <path d="M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
  </I>
);
export const IconEdit = () => (
  <I>
    <path d="M4 20h4L19 9l-4-4L4 16v4z" />
  </I>
);
export const IconCard = () => (
  <I>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M3 10h18M3 14h18M9 5v14M15 5v14" />
  </I>
);
export const IconCoins = () => (
  <I>
    <ellipse cx="12" cy="6" rx="7" ry="3" />
    <path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
  </I>
);
export const IconCheck = () => (
  <I>
    <path d="M5 12l5 5L20 7" />
  </I>
);
