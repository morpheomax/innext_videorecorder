import { useMemo, useRef, useState } from 'react';
import { findNotoEmoji, NOTO_EMOJI_CATEGORIES, notoEmojiList } from '../../features/editor/model/noto-emoji';

interface StickersPanelProps {
  /** Adds an animated Noto emoji by its codepoints. */
  onAdd: (code: string) => void;
  /** Adds a Lottie animation the user picked (.json). */
  onImport: (file: File) => void;
  busy?: boolean;
}

const SHOWN = 48;

/** Animated emoji (Noto, CC BY 4.0) and your own Lottie files, as motion graphics. */
export function StickersPanel({ onAdd, onImport, busy }: StickersPanelProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(-1);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const shown = useMemo(() => {
    const base = query.trim() ? findNotoEmoji(query, 400) : notoEmojiList();
    return (category >= 0 ? base.filter((emoji) => emoji.category === category) : base).slice(0, SHOWN);
  }, [query, category]);

  return (
    <div className="space-y-2 rounded-lg border border-amber-400/20 bg-amber-400/[0.04] p-3" data-testid="stickers-panel">
      <p className="text-[13px] font-medium text-zinc-100">Stickers animados</p>
      <p className="ui-hint">Emoji animados de Google (Noto, CC BY 4.0: gratis en tus videos, el credito se agrega solo). Se agregan en el playhead; muevelos y cambia su entrada, salida y velocidad en el inspector.</p>
      <div className="flex gap-2">
        <input
          className="ui-input h-8 min-w-0 flex-1 text-xs"
          value={query}
          placeholder="Buscar: fire, heart, party, 🔥"
          onChange={(event) => setQuery(event.target.value)}
          title="Busca por el emoji o por su nombre en ingles"
          aria-label="Buscar stickers"
        />
        <select className="ui-input h-8 w-28 text-xs" value={category} onChange={(event) => setCategory(Number(event.target.value))} title="Filtra por categoria" aria-label="Categoria de stickers">
          <option value={-1}>Todas</option>
          {NOTO_EMOJI_CATEGORIES.map((label, index) => (
            <option key={label} value={index}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {shown.length ? (
        <div className="grid grid-cols-8 gap-1">
          {shown.map((emoji) => (
            <button
              key={emoji.code}
              type="button"
              disabled={busy}
              className="flex aspect-square items-center justify-center rounded-md text-[20px] leading-none transition-colors hover:bg-white/[0.08] disabled:opacity-40"
              onClick={() => onAdd(emoji.code)}
              title={`Agregar el sticker animado ${emoji.name}`}
              aria-label={`Agregar sticker ${emoji.name}`}
            >
              {emoji.char}
            </button>
          ))}
        </div>
      ) : (
        <p className="ui-hint">Ningun sticker coincide. Prueba con una palabra en ingles.</p>
      )}
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Archivo Lottie .json"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            onImport(file);
          }
          event.target.value = '';
        }}
      />
      <button type="button" className="ui-btn ui-btn-sm w-full" onClick={() => fileRef.current?.click()} title="Agrega una animacion Lottie (.json) que tengas, por ejemplo de LottieFiles. Revisa su licencia.">
        Importar animacion Lottie (.json)
      </button>
    </div>
  );
}
