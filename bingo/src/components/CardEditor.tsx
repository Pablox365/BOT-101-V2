import { IconCamera } from './icons';
import { useEffect, useRef, useState } from 'react';

import { cardProblems } from '../lib/game';
import { readCard } from '../lib/ocr';

type Props = {
  index: number;
  total: number;
  initial?: number[][];
  onDone: (rows: number[][]) => void;
  onBack?: () => void;
};

const emptyRows = () => [0, 1, 2].map(() => Array<string>(5).fill(''));

const toText = (rows: number[][]) =>
  [0, 1, 2].map((r) => Array.from({ length: 5 }, (_, i) => (rows[r]?.[i] ? String(rows[r][i]) : '')));

/** Foto del cartón → números reconocidos → la persona los revisa. */
export function CardEditor({ index, total, initial, onDone, onBack }: Props) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [rotate, setRotate] = useState(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [cells, setCells] = useState<string[][]>(initial ? toText(initial) : emptyRows());
  const [mode, setMode] = useState<'pick' | 'edit'>(initial ? 'edit' : 'pick');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const scan = async (file: File, rot: number | null) => {
    setBusy(true);
    setError('');
    setProgress(0.05);
    setMode('edit');
    try {
      const rows = await readCard(file, rot, setProgress);
      const count = rows.flat().length;
      setCells(toText(rows));
      if (count < 15) {
        setError(
          count === 0
            ? 'No he podido leer números. Prueba con más luz, de frente, o escríbelos tú.'
            : `He leído ${count} de 15. Completa los que faltan.`,
        );
      }
    } catch (e) {
      console.error(e);
      setError('No he podido leer la foto (¿hay internet?). Escribe los números a mano.');
    } finally {
      setBusy(false);
    }
  };

  const onFile = (f: File | undefined) => {
    if (!f) return;
    setPhoto(f);
    setRotate(0);
    void scan(f, null);
  };

  const rows = cells.map((r) => r.map((v) => Number(v)).filter((v) => v > 0));
  const problems = cells.some((r) => r.some((v) => v === '')) ? [] : cardProblems({ rows });
  const complete = cells.every((r) => r.every((v) => v !== '')) && problems.length === 0;

  const setCell = (r: number, c: number, v: string) => {
    const clean = v.replace(/\D/g, '').slice(0, 2);
    setCells((prev) => prev.map((row, i) => (i === r ? row.map((x, j) => (j === c ? clean : x)) : row)));
  };

  return (
    <div className="editor">
      <div className="step-title">
        <span className="pill">
          Cartón {index + 1} de {total}
        </span>
        <h2>{mode === 'pick' ? 'Haz una foto al cartón' : 'Revisa los números'}</h2>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {mode === 'pick' && (
        <>
          <p className="muted">
            Ponlo en una mesa con buena luz, de frente, y que salga solo un cartón entero. Luego podrás corregir lo que lea mal.
          </p>
          <button type="button" className="btn btn--big btn--gold" onClick={() => fileRef.current?.click()}>
            <IconCamera /> Hacer foto
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => setMode('edit')}>
            Prefiero escribirlos
          </button>
        </>
      )}

      {mode === 'edit' && (
        <>
          {preview && (
            <div className="photo">
              <img src={preview} alt="Tu cartón" style={{ transform: `rotate(${rotate}deg)` }} />
              {busy && (
                <div className="photo__scan">
                  <div className="scanline" />
                  <span>Leyendo números… {Math.round(progress * 100)}%</span>
                </div>
              )}
            </div>
          )}
          {photo && !busy && (
            <div className="row">
              <button type="button" className="btn btn--small btn--ghost" onClick={() => fileRef.current?.click()}>
                Otra foto
              </button>
              <button
                type="button"
                className="btn btn--small btn--ghost"
                onClick={() => {
                  const r = (rotate + 90) % 360;
                  setRotate(r);
                  void scan(photo, r);
                }}
              >
                Girar y leer otra vez
              </button>
            </div>
          )}
          {error && <p className="warn">{error}</p>}

          <div className="grid-edit" aria-busy={busy}>
            {cells.map((row, r) => (
              <div key={r} className="grid-edit__row">
                {row.map((v, c) => (
                  <input
                    key={c}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={v}
                    placeholder="·"
                    aria-label={`Fila ${r + 1}, número ${c + 1}`}
                    onChange={(e) => setCell(r, c, e.target.value)}
                  />
                ))}
              </div>
            ))}
          </div>
          <p className="muted small">3 filas de 5 números, tal y como están en el cartón.</p>
          {problems.map((p) => (
            <p key={p} className="warn">
              {p}
            </p>
          ))}
          {!photo && (
            <button type="button" className="btn btn--ghost" onClick={() => fileRef.current?.click()}>
              <IconCamera /> Mejor hago una foto
            </button>
          )}
        </>
      )}

      <div className="row row--end">
        {onBack && (
          <button type="button" className="btn btn--ghost" onClick={onBack}>
            Atrás
          </button>
        )}
        {mode === 'edit' && (
          <button type="button" className="btn btn--gold" disabled={!complete || busy} onClick={() => onDone(rows)}>
            {index + 1 < total ? 'Siguiente cartón' : 'Listo'}
          </button>
        )}
      </div>
    </div>
  );
}
