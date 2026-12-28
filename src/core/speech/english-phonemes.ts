/**
 * English text to IPA phonemes for the Piper English voices, in the symbol set they were trained
 * on (espeak-ng "en-us" style). English spelling is not phonetic, so words come from the CMU
 * Pronouncing Dictionary (BSD-style license, served from /speech/cmudict-en.txt and downloaded the
 * first time an English voice speaks). Words the dictionary lacks are built from a known stem
 * plus a suffix, from two known words (javascript = java + script), or from spelling rules.
 * No GPL phonemizer (espeak-ng) is involved.
 */
import { splitSentencesWithBreaks } from './spanish-phonemes';
import { PARAGRAPH_MARK } from './pauses';

export type EnglishDialect = 'en-us' | 'en-gb';
/** ARPAbet pronunciation by lower-case word ("hello" -> "HH AH0 L OW1"). */
export type EnglishLookup = (word: string) => string | undefined;

export const ENGLISH_DICTIONARY_URL = '/speech/cmudict-en.txt';

/** Parses the dictionary file: one "word PHONES" line per word. */
export function parseEnglishDictionary(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of text.split('\n')) {
    const space = line.indexOf(' ');
    if (space > 0) {
      map.set(line.slice(0, space), line.slice(space + 1).trim());
    }
  }
  return map;
}

let dictionaryPromise: Promise<Map<string, string>> | null = null;

/** Downloads the dictionary once per page (the browser caches the file too). */
export function loadEnglishDictionary(url = ENGLISH_DICTIONARY_URL) {
  dictionaryPromise ??= fetch(url)
    .then((response) => {
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return response.text();
    })
    .then(parseEnglishDictionary)
    .catch((error) => {
      dictionaryPromise = null;
      throw error;
    });
  return dictionaryPromise;
}

// ---------------------------------------------------------------------------------------------
// Numbers and symbols to words

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ORDINAL_WORDS: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

function belowThousand(value: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  if (hundreds > 0) {
    parts.push(`${ONES[hundreds]} hundred`);
  }
  if (rest > 0) {
    parts.push(rest < 20 ? ONES[rest] : `${TENS[Math.floor(rest / 10)]}${rest % 10 ? `-${ONES[rest % 10]}` : ''}`);
  }
  return parts.join(' ');
}

/** Whole numbers in words, up to the trillions (1250 -> one thousand two hundred fifty). */
export function englishNumberToWords(value: number): string {
  if (!Number.isFinite(value)) {
    return '';
  }
  if (value < 0) {
    return `minus ${englishNumberToWords(-value)}`;
  }
  const whole = Math.floor(value);
  if (whole === 0) {
    return 'zero';
  }
  const scales = ['', 'thousand', 'million', 'billion', 'trillion'];
  const parts: string[] = [];
  let rest = whole;
  for (let scale = 0; rest > 0 && scale < scales.length; scale += 1) {
    const chunk = rest % 1000;
    if (chunk > 0) {
      parts.unshift(`${belowThousand(chunk)}${scales[scale] ? ` ${scales[scale]}` : ''}`);
    }
    rest = Math.floor(rest / 1000);
  }
  return parts.join(' ');
}

/** Years are read in pairs (1999 -> nineteen ninety-nine, 2026 -> twenty twenty-six). */
function yearToWords(value: number) {
  if (value >= 2000 && value < 2010) {
    return englishNumberToWords(value);
  }
  const high = Math.floor(value / 100);
  const low = value % 100;
  return `${englishNumberToWords(high)} ${low === 0 ? 'hundred' : low < 10 ? `oh ${ONES[low]}` : englishNumberToWords(low)}`;
}

function ordinal(value: number) {
  const words = englishNumberToWords(value).split(' ');
  const last = words.pop() ?? '';
  const [head, tail] = last.includes('-') ? [last.slice(0, last.lastIndexOf('-') + 1), last.slice(last.lastIndexOf('-') + 1)] : ['', last];
  const ord = ORDINAL_WORDS[tail] ?? (tail.endsWith('y') ? `${tail.slice(0, -1)}ieth` : `${tail}th`);
  return [...words, `${head}${ord}`].join(' ');
}

function decimalToWords(text: string) {
  const [whole, fraction] = text.split('.');
  const head = englishNumberToWords(Number(whole));
  return fraction ? `${head} point ${[...fraction].map((digit) => ONES[Number(digit)]).join(' ')}` : head;
}

const ABBREVIATIONS: Record<string, string> = {
  'e.g.': 'for example',
  'i.e.': 'that is',
  'etc.': 'et cetera',
  'vs.': 'versus',
  'vs': 'versus',
  'mr.': 'mister',
  'mrs.': 'missus',
  'dr.': 'doctor',
  'st.': 'saint',
  'no.': 'number',
};

/** Writes numbers, currency and symbols as words. */
export function normalizeEnglishText(text: string) {
  return text
    .replace(/[’‘]/g, "'")
    .replace(/\b(e\.g\.|i\.e\.|etc\.|vs\.?|mr\.|mrs\.|dr\.|st\.|no\.)(?=\s|$)/gi, (match) => ABBREVIATIONS[match.toLowerCase()] ?? match)
    .replace(/(\d),(\d{3})/g, '$1$2')
    .replace(/\$\s?(\d+(?:\.\d+)?)/g, (_, amount: string) => `${decimalToWords(amount)} ${amount === '1' ? 'dollar' : 'dollars'}`)
    .replace(/€\s?(\d+(?:\.\d+)?)/g, (_, amount: string) => `${decimalToWords(amount)} euros`)
    .replace(/(\d+(?:\.\d+)?)\s?%/g, (_, amount: string) => `${decimalToWords(amount)} percent`)
    .replace(/\b(\d+)(st|nd|rd|th)\b/gi, (_, digits: string) => ordinal(Number(digits)))
    .replace(/\b(\d+)\.(\d+)\b/g, (match) => decimalToWords(match))
    .replace(/\b\d+\b/g, (digits) => {
      const value = Number(digits);
      return digits.length === 4 && value >= 1100 && value < 2100 && value % 1000 !== 0 ? yearToWords(value) : englishNumberToWords(value);
    })
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' plus ')
    .replace(/=/g, ' equals ')
    .replace(/@/g, ' at ')
    .replace(/#/g, ' hashtag ')
    .replace(/\//g, ' slash ');
}

// ---------------------------------------------------------------------------------------------
// Words to ARPAbet

const LETTER_NAMES: Record<string, string> = {
  a: 'EY1', b: 'B IY1', c: 'S IY1', d: 'D IY1', e: 'IY1', f: 'EH1 F', g: 'JH IY1', h: 'EY1 CH', i: 'AY1', j: 'JH EY1', k: 'K EY1', l: 'EH1 L', m: 'EH1 M',
  n: 'EH1 N', o: 'OW1', p: 'P IY1', q: 'K Y UW1', r: 'AA1 R', s: 'EH1 S', t: 'T IY1', u: 'Y UW1', v: 'V IY1', w: 'D AH1 B AH0 L Y UW0', x: 'EH1 K S', y: 'W AY1', z: 'Z IY1',
};

/** Said without stress inside a sentence (articles, prepositions, auxiliaries, pronouns). */
const FUNCTION_WORDS = new Set([
  'a', 'an', 'the', 'of', 'to', 'and', 'or', 'in', 'on', 'at', 'for', 'from', 'with', 'by', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'am', 'it', 'its', "it's", 'this', 'that', 'he', 'she', 'we',
  'they', 'you', 'i', 'me', 'my', 'your', 'our', 'their', 'his', 'her', 'him', 'them', 'us', 'but', 'if', 'so', 'than', 'do', 'does', 'has', 'have', 'had', 'will', 'would', 'can', 'could', 'should',
  'there', 'into', 'onto', 'than', "i'm", "you're", "we're", "they're",
]);

/** Reduced forms of the commonest function words. */
const WEAK_FORMS: Record<string, string> = { was: 'W AH0 Z', were: 'W ER0', at: 'AE0 T', a: 'AH0', an: 'AH0 N', the: 'DH AH0', of: 'AH0 V', to: 'T AH0', and: 'AH0 N D', for: 'F ER0', or: 'ER0', from: 'F R AH0 M', can: 'K AH0 N', than: 'DH AH0 N' };

const VOWEL_PHONES = new Set(['AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW']);
const VOICELESS = new Set(['P', 'T', 'K', 'F', 'TH']);
const SIBILANTS = new Set(['S', 'Z', 'SH', 'ZH', 'CH', 'JH']);

const isVowelPhone = (phone: string) => VOWEL_PHONES.has(phone.replace(/\d/, ''));
const lastPhone = (arpabet: string) => arpabet.split(' ').pop()?.replace(/\d/, '') ?? '';

/** Endings that can be added to a known word, with the sound they add. */
const SUFFIXES: Array<{ suffix: string; phones: (stem: string) => string; stems: (word: string) => string[] }> = [
  { suffix: "'s", phones: (stem) => (SIBILANTS.has(lastPhone(stem)) ? 'IH0 Z' : VOICELESS.has(lastPhone(stem)) ? 'S' : 'Z'), stems: (word) => [word.slice(0, -2)] },
  { suffix: 'ies', phones: () => 'IY0 Z', stems: (word) => [`${word.slice(0, -3)}y`] },
  { suffix: 'es', phones: (stem) => (SIBILANTS.has(lastPhone(stem)) ? 'IH0 Z' : 'Z'), stems: (word) => [word.slice(0, -2), word.slice(0, -1)] },
  { suffix: 's', phones: (stem) => (SIBILANTS.has(lastPhone(stem)) ? 'IH0 Z' : VOICELESS.has(lastPhone(stem)) ? 'S' : 'Z'), stems: (word) => [word.slice(0, -1)] },
  { suffix: 'ed', phones: (stem) => (['T', 'D'].includes(lastPhone(stem)) ? 'IH0 D' : VOICELESS.has(lastPhone(stem)) || ['S', 'SH', 'CH'].includes(lastPhone(stem)) ? 'T' : 'D'), stems: (word) => [word.slice(0, -2), word.slice(0, -1), word.slice(0, -3)] },
  { suffix: 'ing', phones: () => 'IH0 NG', stems: (word) => [word.slice(0, -3), `${word.slice(0, -3)}e`, word.slice(0, -4)] },
  { suffix: 'ers', phones: () => 'ER0 Z', stems: (word) => [word.slice(0, -3), word.slice(0, -2), word.slice(0, -4)] },
  { suffix: 'er', phones: () => 'ER0', stems: (word) => [word.slice(0, -2), word.slice(0, -1), word.slice(0, -3)] },
  { suffix: 'ly', phones: () => 'L IY0', stems: (word) => [word.slice(0, -2)] },
  { suffix: 'ness', phones: () => 'N AH0 S', stems: (word) => [word.slice(0, -4)] },
  { suffix: 'ment', phones: () => 'M AH0 N T', stems: (word) => [word.slice(0, -4)] },
  { suffix: 'ful', phones: () => 'F AH0 L', stems: (word) => [word.slice(0, -3)] },
  { suffix: 'able', phones: () => 'AH0 B AH0 L', stems: (word) => [word.slice(0, -4), `${word.slice(0, -4)}e`] },
];

/** Spelling rules for words nobody wrote down, longest match first. Stress goes on the first vowel. */
const SPELLING_RULES: Array<[string, string]> = [
  ['tion', 'SH AH0 N'], ['sion', 'ZH AH0 N'], ['ture', 'CH ER0'], ['ough', 'AO'], ['augh', 'AO'], ['eigh', 'EY'], ['igh', 'AY'], ['tch', 'CH'], ['dge', 'JH'], ['sch', 'SH'],
  ['ck', 'K'], ['ch', 'CH'], ['sh', 'SH'], ['th', 'TH'], ['ph', 'F'], ['wh', 'W'], ['ng', 'NG'], ['qu', 'K W'], ['kn', 'N'], ['wr', 'R'], ['gh', ''],
  ['ee', 'IY'], ['ea', 'IY'], ['oo', 'UW'], ['ou', 'AW'], ['ow', 'OW'], ['ai', 'EY'], ['ay', 'EY'], ['oa', 'OW'], ['oi', 'OY'], ['oy', 'OY'], ['au', 'AO'], ['aw', 'AO'], ['ew', 'UW'], ['ie', 'IY'], ['ei', 'EY'], ['ue', 'UW'],
  ['ar', 'AA R'], ['er', 'ER'], ['ir', 'ER'], ['ur', 'ER'], ['or', 'AO R'],
  ['a', 'AE'], ['e', 'EH'], ['i', 'IH'], ['o', 'AA'], ['u', 'AH'], ['y', 'IY'],
  ['b', 'B'], ['c', 'K'], ['d', 'D'], ['f', 'F'], ['g', 'G'], ['h', 'HH'], ['j', 'JH'], ['k', 'K'], ['l', 'L'], ['m', 'M'], ['n', 'N'], ['p', 'P'], ['q', 'K'], ['r', 'R'], ['s', 'S'], ['t', 'T'], ['v', 'V'], ['w', 'W'], ['x', 'K S'], ['z', 'Z'],
];

const LONG_VOWEL: Record<string, string> = { a: 'EY', e: 'IY', i: 'AY', o: 'OW', u: 'UW' };

function spellingToArpabet(word: string): string {
  const phones: string[] = [];
  let index = 0;
  while (index < word.length) {
    const rest = word.slice(index);
    // Silent final e, and the long vowel it makes (make, code, time): vowel + consonant + e at the end.
    if (/^[aeiou][bcdfgklmnprstvz]e$/.test(rest)) {
      phones.push(LONG_VOWEL[rest[0]], ...(SPELLING_RULES.find(([letters]) => letters === rest[1])?.[1].split(' ') ?? []));
      break;
    }
    if (rest[0] === 'c' && /^[eiy]/.test(rest.slice(1))) {
      phones.push('S');
      index += 1;
      continue;
    }
    if (rest[0] === 'g' && /^[eiy]/.test(rest.slice(1)) && index > 0) {
      phones.push('JH');
      index += 1;
      continue;
    }
    if (rest === 'y' && index > 0) {
      phones.push('IY');
      break;
    }
    if (rest === 'e' && index > 0) {
      break;
    }
    const rule = SPELLING_RULES.find(([letters]) => rest.startsWith(letters));
    if (!rule) {
      index += 1;
      continue;
    }
    if (rule[1]) {
      phones.push(...rule[1].split(' '));
    }
    index += rule[0].length;
  }
  let stressed = false;
  return phones
    .filter(Boolean)
    .map((phone) => {
      if (!VOWEL_PHONES.has(phone)) {
        return phone;
      }
      const mark = stressed ? '0' : '1';
      stressed = true;
      return phone === 'AH' && mark === '0' ? 'AH0' : `${phone}${mark}`;
    })
    .join(' ');
}

function spelledArpabet(token: string) {
  const letters = [...token.toLowerCase()].filter((letter) => letter in LETTER_NAMES);
  return letters.map((letter, index) => (index === letters.length - 1 ? LETTER_NAMES[letter] : LETTER_NAMES[letter].replace(/1/g, '2'))).join(' ');
}

/** ARPAbet for one word: dictionary, then stem + suffix, then two known words, then spelling. */
export function wordArpabet(word: string, lookup: EnglishLookup): string {
  const known = lookup(word);
  if (known) {
    return known;
  }
  if (word.includes('-')) {
    return word.split('-').filter(Boolean).map((part) => wordArpabet(part, lookup)).join(' ');
  }
  for (const { suffix, phones, stems } of SUFFIXES) {
    if (word.length > suffix.length + 2 && word.endsWith(suffix)) {
      for (const stem of stems(word)) {
        const base = stem.length >= 2 ? lookup(stem) : undefined;
        if (base) {
          return `${base} ${phones(base)}`;
        }
      }
    }
  }
  for (let cut = word.length - 3; cut >= 3; cut -= 1) {
    const head = lookup(word.slice(0, cut));
    const tail = lookup(word.slice(cut));
    if (head && tail) {
      return `${head} ${tail.replace(/1/g, '2')}`;
    }
  }
  return spellingToArpabet(word.replace(/'/g, ''));
}

// ---------------------------------------------------------------------------------------------
// ARPAbet to IPA (espeak-ng en-us symbols)

const CONSONANTS: Record<string, string> = {
  B: 'b', CH: 'tʃ', D: 'd', DH: 'ð', F: 'f', G: 'ɡ', HH: 'h', JH: 'dʒ', K: 'k', L: 'l', M: 'm', N: 'n', NG: 'ŋ', P: 'p', R: 'ɹ', S: 's', SH: 'ʃ', T: 't', TH: 'θ', V: 'v', W: 'w', Y: 'j', Z: 'z', ZH: 'ʒ',
};
const STRESSED_VOWELS: Record<string, string> = {
  AA: 'ɑː', AE: 'æ', AH: 'ʌ', AO: 'ɔː', AW: 'aʊ', AY: 'aɪ', EH: 'ɛ', ER: 'ɜː', EY: 'eɪ', IH: 'ɪ', IY: 'iː', OW: 'oʊ', OY: 'ɔɪ', UH: 'ʊ', UW: 'uː',
};
const UNSTRESSED_VOWELS: Record<string, string> = { ...STRESSED_VOWELS, AH: 'ə', ER: 'ɚ', IY: 'i', UW: 'u' };

/** One word's ARPAbet to IPA. `stress` false drops the word's stress marks (function words). */
export function arpabetToIpa(arpabet: string, options: { stress?: boolean; dialect?: EnglishDialect } = {}): string {
  const { stress = true, dialect = 'en-us' } = options;
  const phones = arpabet.split(/\s+/).filter(Boolean);
  let out = '';
  phones.forEach((phone, index) => {
    const base = phone.replace(/\d/, '');
    const level = phone.match(/\d/)?.[0] ?? '';
    if (VOWEL_PHONES.has(base)) {
      const mark = stress ? (level === '1' ? 'ˈ' : level === '2' ? 'ˌ' : '') : '';
      const table = level === '0' || !stress ? UNSTRESSED_VOWELS : STRESSED_VOWELS;
      // A final unstressed "ee" sound is short (happy -> hˈæpi).
      out += mark + (base === 'IY' && level === '0' && index < phones.length - 1 ? 'ɪ' : table[base]);
      return;
    }
    // American flap: t between a vowel (or r) and an unstressed vowel (water, better, city).
    if (dialect === 'en-us' && base === 'T') {
      const previous = phones[index - 1] ?? '';
      const next = phones[index + 1] ?? '';
      if ((isVowelPhone(previous) || previous === 'R') && isVowelPhone(next) && next.endsWith('0')) {
        out += 'ɾ';
        return;
      }
    }
    out += CONSONANTS[base] ?? '';
  });
  return dialect === 'en-gb' ? toBritish(out) : out;
}

/** en-us IPA to the non-rhotic British set the "en" voices use. */
function toBritish(ipa: string) {
  return ipa
    .replace(/oʊ/g, 'əʊ')
    .replace(/ɚ/g, 'ə')
    .replace(/ɪɹ(?![aeiouɑæʌɔəɛɜɪʊ])/g, 'ɪə')
    .replace(/ɛɹ(?![aeiouɑæʌɔəɛɜɪʊ])/g, 'eə')
    .replace(/ʊɹ(?![aeiouɑæʌɔəɛɜɪʊ])/g, 'ʊə')
    .replace(/ɹ(?![aeiouɑæʌɔəɛɜɪʊˈˌ])/g, '');
}

// ---------------------------------------------------------------------------------------------
// Sentences

/** One sentence to phoneme symbols, with espeak-style spaces and punctuation. */
export function englishSentencePhonemes(sentence: string, lookup: EnglishLookup, dialect: EnglishDialect = 'en-us'): string[] {
  const text = normalizeEnglishText(sentence).replace(/["“”«»()[\]]/g, ' ').replace(/[—–]/g, ',').replace(/…/g, '.');
  const tokens = text.match(/[A-Za-z][A-Za-z'-]*|[,.;:!?]/g) ?? [];
  const words = tokens.filter((token) => /[a-z]/i.test(token));
  const pieces: string[] = [];
  tokens.forEach((token, index) => {
    if (/^[,.;:!?]$/.test(token)) {
      pieces.push(token);
      return;
    }
    const lower = token.toLowerCase().replace(/^'+|'+$/g, '');
    const allCaps = token.length > 1 && token === token.toUpperCase();
    const spell = allCaps && (token.length <= 3 || !/[AEIOUY]/.test(token));
    let arpabet: string;
    let stress = true;
    if (spell) {
      arpabet = spelledArpabet(token);
    } else if (words.length > 1 && FUNCTION_WORDS.has(lower)) {
      stress = false;
      const next = tokens[index + 1]?.toLowerCase() ?? '';
      arpabet = lower === 'the' && /^[aeiou]/.test(next) ? 'DH IY0' : WEAK_FORMS[lower] ?? wordArpabet(lower, lookup);
    } else {
      arpabet = wordArpabet(lower, lookup);
    }
    const ipa = arpabetToIpa(arpabet, { stress, dialect });
    if (ipa) {
      pieces.push(' ', ipa);
    }
  });
  // Spaces as espeak writes them: one between words, one after inner punctuation, none at the ends.
  const joined = pieces.join('').replace(/\s+([,.;:!?])/g, '$1').replace(/([,;:])(?=\S)/g, '$1 ').replace(/\s+/g, ' ').trim();
  return [...joined];
}

/** Text to phoneme symbol lists, one per sentence. */
export function englishPhonemes(text: string, lookup: EnglishLookup, dialect: EnglishDialect = 'en-us'): string[][] {
  return splitSentencesWithBreaks(text).map(({ sentence, paragraphEnd }) => {
    const symbols = englishSentencePhonemes(sentence, lookup, dialect);
    return paragraphEnd ? [...symbols, PARAGRAPH_MARK] : symbols;
  });
}
