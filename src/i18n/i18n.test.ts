import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DYNAMIC_KEYS, en } from './en';
import { setLocale, t, translate } from './index';
import { extractKeys } from './keys';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return /\.(ts|tsx|astro)$/.test(name) && !name.includes('.test.') ? [path] : [];
  });
}

const used = new Set(sourceFiles('src').flatMap((file) => extractKeys(readFileSync(file, 'utf8'))));

describe('i18n', () => {
  afterEach(() => setLocale('es'));

  it('has an English entry for every t() key in the source', () => {
    const missing = [...used].filter((key) => !(key in en));
    expect(missing).toEqual([]);
  });

  it('has no stale entries', () => {
    const stale = Object.keys(en).filter((key) => !used.has(key) && !DYNAMIC_KEYS.includes(key));
    expect(stale).toEqual([]);
  });

  it('keeps the placeholders of each key', () => {
    const broken = Object.entries(en).filter(([key, value]) => {
      const allowed = new Set([...key.matchAll(/\{(\w+)\}/g)].map((match) => match[1]));
      return [...value.matchAll(/\{(\w+)\}/g)].some((match) => !allowed.has(match[1]));
    });
    expect(broken).toEqual([]);
  });

  it('translates and fills placeholders', () => {
    expect(t('Exportar video')).toBe('Exportar video');
    setLocale('en');
    expect(t('Exportar video')).toBe('Export video');
    expect(t('Transcripcion lista: {length} palabras.', { length: 12 })).toBe('Transcript ready: 12 words.');
    expect(translate('en', 'Texto sin traduccion')).toBe('Texto sin traduccion');
  });
});
