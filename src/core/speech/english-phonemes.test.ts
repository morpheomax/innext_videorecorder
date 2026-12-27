import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { arpabetToIpa, englishNumberToWords, englishPhonemes, normalizeEnglishText, parseEnglishDictionary, wordArpabet } from './english-phonemes';

const dictionary = parseEnglishDictionary(readFileSync('public/speech/cmudict-en.txt', 'utf8'));
const lookup = (word: string) => dictionary.get(word);
const say = (text: string, dialect: 'en-us' | 'en-gb' = 'en-us') => englishPhonemes(text, lookup, dialect).map((sentence) => sentence.join(''));

describe('english phonemes', () => {
  it('reads words from the dictionary with espeak-style stress', () => {
    expect(say('Hello world.')).toEqual(['həlˈoʊ wˈɜːld.']);
    expect(arpabetToIpa('W AO1 T ER0')).toBe('wˈɔːɾɚ');
  });

  it('reduces function words and keeps punctuation spacing', () => {
    expect(say('The map, and the array.')).toEqual(['ðə mˈæp, ənd ði ɚˈeɪ.']);
  });

  it('builds unknown words from stems, compounds and spelling', () => {
    expect(wordArpabet('javascript', lookup)).toMatch(/^JH AA1 V AH0 S K R IH2 P T$/);
    expect(wordArpabet('refactoring', lookup)).toContain('IH0 NG');
    expect(wordArpabet('blorptake', lookup)).toMatch(/B L/);
  });

  it('spells short acronyms and writes numbers as words', () => {
    expect(say('Use the API.')[0]).toContain('ˌeɪpˌiːˈaɪ');
    expect(englishNumberToWords(1250)).toBe('one thousand two hundred fifty');
    expect(normalizeEnglishText('In 2026 we grew 15% and sold $3.5 on the 21st.')).toBe('In twenty twenty-six we grew fifteen percent and sold three point five dollars on the twenty-first.');
  });

  it('uses non-rhotic vowels for British voices', () => {
    expect(say('Car home.', 'en-gb')).toEqual(['kˈɑː hˈəʊm.']);
  });

  it('splits sentences', () => {
    expect(say('One. Two! Three?')).toHaveLength(3);
  });
});
