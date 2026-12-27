import { t } from '../../../i18n';
import { useEffect, useState } from 'react';
import { getStockKey, setStockKey, type KeyedProvider } from '../../../core/stock/stock';

const KEY_FIELDS: Array<{ provider: KeyedProvider; label: string; placeholder: string; link: string; linkText: string; linkTitle: string }> = [
  {
    provider: 'pixabay',
    label: t('Pixabay'),
    placeholder: t('Key de Pixabay (recomendada)'),
    link: 'https://pixabay.com/api/docs/',
    linkText: t('Conseguir una key gratis en Pixabay'),
    linkTitle: t('Crea una cuenta gratis en Pixabay: tu API key aparece en su pagina de documentacion'),
  },
  {
    provider: 'pexels',
    label: t('Pexels'),
    placeholder: t('Key de Pexels (si ya tienes)'),
    link: 'https://www.pexels.com/api/',
    linkText: t('Pexels pauso las keys nuevas; las que ya existen siguen sirviendo'),
    linkTitle: t('Pagina de la API de Pexels'),
  },
];

function KeyField({ field, onNotify }: { field: (typeof KEY_FIELDS)[number]; onNotify: (message: string) => void }) {
  const [key, setKey] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    const stored = getStockKey(field.provider);
    setKey(stored);
    setSaved(Boolean(stored));
  }, [field.provider]);
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-[1fr_auto] gap-1.5">
        <input
          type="password"
          autoComplete="off"
          className="ui-input h-8 w-full font-mono text-xs"
          placeholder={field.placeholder}
          value={key}
          onChange={(event) => {
            setKey(event.target.value);
            setSaved(false);
          }}
          aria-label={t('API key de {label}', { label: field.label })}
          title={t('Tu API key de {label}: se usa solo desde este navegador', { label: field.label })}
        />
        <button
          type="button"
          className="ui-btn ui-btn-sm h-8"
          onClick={() => {
            setStockKey(field.provider, key);
            setSaved(Boolean(key.trim()));
            onNotify(key.trim() ? t('Key de {label} guardada en este navegador.', { label: field.label }) : t('Key de {label} quitada.', { label: field.label }));
          }}
          title={t('Guarda la key en este navegador (o la quita si el campo esta vacio)')}
        >
          {saved ? t('Guardada') : t('Guardar')}
        </button>
      </div>
      <a className="text-[11px] text-emerald-300 underline" href={field.link} target="_blank" rel="noopener noreferrer" title={field.linkTitle}>
        {field.linkText}
      </a>
    </div>
  );
}

/** Free stock video settings (the user's own keys) and the credits of stock media in use. */
export function StockPanel({ credits, onNotify }: { credits: string[]; onNotify: (message: string) => void }) {
  return (
    <div className="space-y-2 rounded-lg border border-white/[0.07] bg-white/[0.02] p-3" data-testid="stock-panel">
      <p className="text-[13px] font-medium text-zinc-100">{t('Videos de stock')}</p>
      <p className="ui-hint">
        {t('Para reels sin material propio: la IA busca videos gratis y los corta por ti. Sin configurar nada usa Wikimedia Commons (muchos piden credito al autor) y la biblioteca de la NASA. Con tu API key gratis de Pixabay tendras muchos mas videos, sin necesidad de credito. Tus keys se guardan solo en este navegador y cada busqueda corre por tu cuenta.')}
      </p>
      {KEY_FIELDS.map((field) => (
        <KeyField key={field.provider} field={field} onNotify={onNotify} />
      ))}
      {credits.length > 0 ? (
        <div className="space-y-1.5 pt-1">
          <p className="ui-label">{t('Creditos para la descripcion del video')}</p>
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
            title={t('Copia los creditos para pegarlos en la descripcion de tu publicacion')}
          >
            {t('Copiar creditos')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
