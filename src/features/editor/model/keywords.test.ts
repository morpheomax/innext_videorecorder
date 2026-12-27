import { describe, expect, it } from 'vitest';
import { keywordInk, keywordKey, keywordKeys, pickKeywords } from './keywords';
import { withKeywords } from './transcript';

describe('key words', () => {
  it('matches words without case, accents or punctuation', () => {
    expect(keywordKey('¡Canción!')).toBe('cancion');
    expect([...keywordKeys(['Inteligencia Artificial', ' 3 '])]).toEqual(['inteligencia', 'artificial', '3']);
  });

  it('picks a number first, else the longest meaningful word', () => {
    expect(pickKeywords(['Hazlo en 3 pasos simples'])).toEqual(['3']);
    expect(pickKeywords(['Esto es para todos los creadores'])).toEqual(['creadores']);
    expect(pickKeywords(['y en el de la'])).toEqual([]);
  });

  it('keeps only the key words that are in the caption', () => {
    expect(withKeywords({}, 'Gratis para siempre', { words: ['gratis', 'nube'] }).textAnimation?.keywords).toEqual(['gratis']);
    expect(withKeywords({}, 'Nada que ver', { words: ['gratis'] })).toEqual({});
    expect(withKeywords({}, 'Nada que ver', { words: ['gratis'], auto: true }).textAnimation?.keywords).toEqual(['nada']);
  });

  it('draws dark words on light boxes and white on dark ones', () => {
    expect(keywordInk('#facc15')).toBe('#111827');
    expect(keywordInk('#1e1b4b')).toBe('#ffffff');
  });
});
