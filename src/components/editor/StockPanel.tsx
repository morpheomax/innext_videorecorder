import { useEffect, useState } from 'react';
import { getPexelsKey, setPexelsKey } from '../../core/stock/stock';

/** Free stock video settings (the user's own Pexels key) and the credits of stock media in use. */
export function StockPanel({ credits, onNotify }: { credits: string[]; onNotify: (message: string) => void }) {
  const [key, setKey] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    const stored = getPexelsKey();
    setKey(stored);
    setSaved(Boolean(stored));
  }, []);
  return (
    <div className="space-y-2 rounded-lg border border-white/[0.07] bg-white/[0.02] p-3">
      <p className="text-[13px] font-medium text-zinc-100">Videos de stock</p>
      <p className="ui-hint">
        Para reels sin material propio: la IA busca videos gratis y los corta por ti. Sin configurar nada usa Wikimedia Commons (pide credito al autor). Con tu API key gratis de Pexels tendra muchos mas videos, sin necesidad de credito. Tu key se guarda solo en este navegador.
      </p>
      <div className="grid grid-cols-[1fr_auto] gap-1.5">
        <input
          type="password"
          autoComplete="off"
          className="ui-input h-8 w-full font-mono text-xs"
          placeholder="API key de Pexels (opcional)"
          value={key}
          onChange={(event) => {
            setKey(event.target.value);
            setSaved(false);
          }}
          aria-label="API key de Pexels"
          title="Tu API key gratuita de Pexels: se usa solo desde este navegador"
        />
        <button
          type="button"
          className="ui-btn ui-btn-sm h-8"
          onClick={() => {
            setPexelsKey(key);
            setSaved(Boolean(key.trim()));
            onNotify(key.trim() ? 'Key de Pexels guardada en este navegador.' : 'Key de Pexels quitada.');
          }}
          title="Guarda la key en este navegador (o la quita si el campo esta vacio)"
        >
          {saved ? 'Guardada' : 'Guardar'}
        </button>
      </div>
      <a className="text-[11px] text-emerald-300 underline" href="https://www.pexels.com/api/" target="_blank" rel="noopener noreferrer" title="Crea una cuenta gratis en Pexels y copia tu API key">
        Conseguir una key gratis en Pexels
      </a>
      {credits.length > 0 ? (
        <div className="space-y-1.5 pt-1">
          <p className="ui-label">Creditos para la descripcion del video</p>
          <ul className="max-h-32 space-y-1 overflow-y-auto text-[10px] leading-4 text-zinc-400">
            {credits.map((credit) => (
              <li key={credit}>{credit}</li>
            ))}
          </ul>
          <button
            type="button"
            className="ui-btn ui-btn-sm w-full"
            onClick={() => {
              void navigator.clipboard?.writeText(credits.join('\n'));
              onNotify('Creditos copiados.');
            }}
            title="Copia los creditos para pegarlos en la descripcion de tu publicacion"
          >
            Copiar creditos
          </button>
        </div>
      ) : null}
    </div>
  );
}
