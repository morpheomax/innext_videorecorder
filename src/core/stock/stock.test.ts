import { describe, expect, it } from 'vitest';
import { commonsAuthor, stockCredit } from './stock';

describe('stock credits', () => {
  it('replaces placeholder Commons authors', () => {
    expect(commonsAuthor('me')).toBe('autor en Wikimedia Commons');
    expect(commonsAuthor(' Own work ')).toBe('autor en Wikimedia Commons');
    expect(commonsAuthor('')).toBe('autor en Wikimedia Commons');
    expect(commonsAuthor('Mostafameraji')).toBe('Mostafameraji');
  });

  it('formats a credit line', () => {
    expect(stockCredit({ title: 'Olas', author: 'Ana', license: 'CC0', pageUrl: 'https://x', provider: 'commons' })).toBe('"Olas" de Ana (Wikimedia Commons, CC0) https://x');
  });
});
