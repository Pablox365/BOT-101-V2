import { useState } from 'react';

import { Ball } from '../components/ui';
import { makeCode, makeId, newGame } from '../lib/game';
import { lastAdminCode, lastPlayerCode, loadAdmin, saveAdmin } from '../lib/local';

export function Home() {
  const [code, setCode] = useState('');
  const adminCode = lastAdminCode();
  const resumeAdmin = adminCode && loadAdmin(adminCode) ? adminCode : null;
  const playerCode = lastPlayerCode();

  const create = () => {
    const c = makeCode();
    saveAdmin(c, { key: makeId(), state: newGame(c) });
    location.hash = `#/admin/${c}`;
  };

  return (
    <div className="home">
      <div className="hero">
        <div className="hero__balls">
          <Ball n={7} size={56} />
          <Ball n={42} size={84} />
          <Ball n={89} size={56} />
        </div>
        <h1>
          Bingo <em>en familia</em>
        </h1>
        <p className="muted">Uno saca las bolas con la cámara; los demás lo ven al instante en su móvil y la app tacha sus cartones.</p>
      </div>

      <div className="panel">
        <h2>¿Sacas tú las bolas?</h2>
        <button type="button" className="btn btn--big btn--gold" onClick={create}>
          👑 Crear partida
        </button>
        {resumeAdmin && (
          <a className="btn btn--ghost" href={`#/admin/${resumeAdmin}`}>
            Volver a la partida {resumeAdmin}
          </a>
        )}
      </div>

      <div className="panel">
        <h2>¿Vas a jugar?</h2>
        <p className="muted small">Escanea el QR del que saca las bolas, o escribe el código.</p>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim().length >= 4) location.hash = `#/j/${code.trim().toUpperCase()}`;
          }}
        >
          <input
            className="code-input"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            placeholder="CÓDIGO"
            maxLength={8}
            autoCapitalize="characters"
            aria-label="Código de la partida"
          />
          <button type="submit" className="btn btn--gold" disabled={code.trim().length < 4}>
            Entrar
          </button>
        </form>
        {playerCode && (
          <a className="btn btn--ghost" href={`#/j/${playerCode}`}>
            Volver a mi partida {playerCode}
          </a>
        )}
      </div>
    </div>
  );
}
