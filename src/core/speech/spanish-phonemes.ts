/**
 * Spanish (Latin American) text to IPA phonemes, in the symbol set Piper voices are trained on
 * (espeak-ng "es-419" style output), written as rules: Spanish spelling is almost phonetic, so no
 * pronunciation dictionary (and no GPL phonemizer) is needed. Covers stress (written accents and
 * the default rules), secondary stress, diphthongs and hiatus, the soft b/d/g between vowels, tap
 * and trill r, seseo, nasal assimilation and numbers written as digits.
 */
import { PARAGRAPH_MARK, closingMark, pauseAfter } from './pauses';

const ACCENTED: Record<string, string> = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u' };
const STRONG = new Set(['a', 'e', 'o']);
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);
/** Unstressed in a sentence (articles, prepositions, clitics, conjunctions). */
const UNSTRESSED = new Set([
  'el', 'la', 'los', 'las', 'lo', 'le', 'les', 'de', 'del', 'a', 'al', 'en', 'con', 'por', 'sin', 'según', 'que', 'y', 'e', 'o', 'u', 'ni', 'si', 'me', 'te', 'se', 'nos', 'os', 'mi', 'mis', 'tu', 'tus', 'su', 'sus', 'donde', 'porque', 'pues', 'aunque', 'mientras', 'tan', 'muy',
]);
/** Words said with only a secondary stress in a sentence (two-syllable prepositions). */
const WEAK_STRESS = new Set(['para', 'sobre', 'entre', 'hasta', 'desde', 'hacia', 'pero', 'como', 'cuando']);

/** Letter names, for abbreviations spelled out (MP4 -> eme pe cuatro). B/D/G soften later. */
const LETTERS: Record<string, string> = {
  a: 'a', b: 'Be', c: 'se', d: 'De', e: 'e', f: 'efe', g: 'xe', h: 'atʃe', i: 'i', j: 'xota', k: 'ka', l: 'ele', m: 'eme', n: 'ene', ñ: 'eɲe', o: 'o', p: 'pe', q: 'ku', r: 'ere', s: 'ese', t: 'te', u: 'u', v: 'uBe', w: 'uBleBe', x: 'ekis', y: 'iɣɾjeɣa', z: 'seta',
};

/** An abbreviation spelled letter by letter: secondary stress on each letter, primary on the last. */
function spelledPhonemes(token: string): string[] {
  const letters = [...token].filter((letter) => letter in LETTERS);
  return letters.flatMap((letter, index) => {
    const name = [...(castilian && (letter === 'c' || letter === 'z') ? LETTERS[letter].replace('s', 'θ') : LETTERS[letter])];
    const last = index === letters.length - 1;
    const vowelAt = name.findIndex((symbol) => 'aeiou'.includes(symbol));
    const out = [...name];
    // Letter names that start with e and carry the primary stress open it (ˈɛse, ˈɛfe).
    if (last && vowelAt === 0 && out[0] === 'e' && out.length > 1) {
      out[0] = 'ɛ';
    }
    out.splice(vowelAt, 0, last ? 'ˈ' : 'ˌ');
    return out;
  });
}

interface Unit {
  /** Phoneme symbols (one code point each, as in the voice's phoneme map). */
  sounds: string[];
  vowel: boolean;
  /** Written with an accent mark. */
  accent?: boolean;
  /** Base letter for vowels, to tell weak (i, u) from strong (a, e, o). */
  letter?: string;
}

const ONES = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const HUNDREDS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

/** A whole number in words (up to the billions). */
export function numberToWords(value: number): string {
  if (!Number.isFinite(value)) {
    return '';
  }
  const n = Math.floor(Math.abs(value));
  const sign = value < 0 ? 'menos ' : '';
  if (n < 30) {
    return sign + ONES[n];
  }
  if (n < 100) {
    const unit = n % 10;
    return sign + TENS[Math.floor(n / 10)] + (unit ? ` y ${ONES[unit]}` : '');
  }
  if (n < 1000) {
    if (n === 100) {
      return `${sign}cien`;
    }
    const rest = n % 100;
    return sign + HUNDREDS[Math.floor(n / 100)] + (rest ? ` ${numberToWords(rest)}` : '');
  }
  if (n < 1_000_000) {
    const thousands = Math.floor(n / 1000);
    const rest = n % 1000;
    const head = thousands === 1 ? 'mil' : `${numberToWords(thousands).replace(/uno$/, 'un')} mil`;
    return sign + head + (rest ? ` ${numberToWords(rest)}` : '');
  }
  const millions = Math.floor(n / 1_000_000);
  const rest = n % 1_000_000;
  const head = millions === 1 ? 'un millón' : `${numberToWords(millions).replace(/uno$/, 'un')} millones`;
  return sign + head + (rest ? ` ${numberToWords(rest)}` : '');
}

/** Digits, symbols and abbreviations to words. */
export function normalizeSpanishText(text: string) {
  return text
    .replace(/(\p{L})(\d)/gu, '$1 $2')
    .replace(/(\d)(\p{L})/gu, '$1 $2')
    .replace(/(\d+)\s*%/g, '$1 por ciento')
    .replace(/\$\s*(\d+)/g, '$1 dólares')
    .replace(/(\d+)([.,])(\d+)/g, (_, whole: string, mark: string, part: string) => `${numberToWords(Number(whole))} ${mark === '.' ? 'punto' : 'coma'} ${part.split('').map((digit) => ONES[Number(digit)]).join(' ')}`)
    .replace(/\s*\+\s*/g, ' más ')
    .replace(/\d+/g, (digits) => numberToWords(Number(digits)))
    .replace(/&/g, ' y ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Spain (espeak-ng "es"): distinción and lleísmo, so c before e/i and z are θ and ll is ʎ. Latin
 * America ("es-419", the default): seseo, ll like y. Set for the duration of one spanishPhonemes call.
 */
let castilian = false;

/** Letters of one lowercase word to sound units (vowels kept apart for syllables). */
function wordUnits(word: string): Unit[] {
  const units: Unit[] = [];
  const at = (i: number) => word[i] ?? '';
  const isVowelLetter = (c: string) => VOWELS.has(ACCENTED[c] ?? c) || c === 'ü';
  for (let i = 0; i < word.length; i += 1) {
    const c = word[i];
    const next = at(i + 1);
    const base = ACCENTED[c] ?? c;
    if (VOWELS.has(base)) {
      units.push({ sounds: [base], vowel: true, accent: c in ACCENTED, letter: base });
      continue;
    }
    switch (c) {
      case 'ü':
        units.push({ sounds: ['u'], vowel: true, letter: 'u' });
        break;
      case 'y':
        // A vowel at the end of a word (hoy, muy) or alone; a consonant before a vowel.
        if (word === 'y' || !isVowelLetter(next)) {
          units.push({ sounds: ['i'], vowel: true, letter: 'i' });
        } else {
          units.push({ sounds: ['ʝ'], vowel: false });
        }
        break;
      case 'b':
      case 'v':
        units.push({ sounds: ['B'], vowel: false });
        break;
      case 'd':
        units.push({ sounds: ['D'], vowel: false });
        break;
      case 'g':
        if (next === 'e' || next === 'i' || next === 'é' || next === 'í') {
          units.push({ sounds: ['x'], vowel: false });
        } else if (next === 'u' && /[eéií]/.test(at(i + 2))) {
          units.push({ sounds: ['G'], vowel: false });
          i += 1; // silent u
        } else {
          units.push({ sounds: ['G'], vowel: false });
        }
        break;
      case 'c':
        if (next === 'h') {
          units.push({ sounds: ['t', 'ʃ'], vowel: false });
          i += 1;
        } else if (/[eéií]/.test(next)) {
          units.push({ sounds: [castilian ? 'θ' : 's'], vowel: false });
        } else {
          units.push({ sounds: ['k'], vowel: false });
        }
        break;
      case 'q':
        units.push({ sounds: ['k'], vowel: false });
        if (next === 'u') {
          i += 1;
        }
        break;
      case 'k':
        units.push({ sounds: ['k'], vowel: false });
        break;
      case 'p':
        // p before t is held a little longer (acepta -> asˈepːta).
        units.push({ sounds: next === 't' ? ['p', 'ː'] : ['p'], vowel: false });
        break;
      case 's':
        // "sc" before e/i is a single s with seseo (escena); in Spain both are said (esθena).
        if (!castilian && next === 'c' && /[eéií]/.test(at(i + 2))) {
          break;
        }
        units.push({ sounds: ['s'], vowel: false });
        break;
      case 'z':
        units.push({ sounds: [castilian ? 'θ' : 's'], vowel: false });
        break;
      case 'x':
        units.push({ sounds: i === 0 ? ['s'] : ['k', 's'], vowel: false });
        break;
      case 'j':
        units.push({ sounds: ['x'], vowel: false });
        break;
      case 'h':
        break;
      case 'l':
        if (next === 'l') {
          units.push({ sounds: castilian ? ['ʎ'] : i === 0 ? ['ʝ'] : ['j', 'j'], vowel: false });
          i += 1;
        } else {
          units.push({ sounds: ['l'], vowel: false });
        }
        break;
      case 'ñ':
        units.push({ sounds: ['ɲ'], vowel: false });
        break;
      case 'r':
        if (next === 'r') {
          units.push({ sounds: ['r'], vowel: false });
          i += 1;
        } else if (i === 0 || /[nls]/.test(at(i - 1))) {
          units.push({ sounds: ['r'], vowel: false });
        } else {
          units.push({ sounds: ['ɾ'], vowel: false });
        }
        break;
      case 'w':
        units.push({ sounds: ['w'], vowel: false });
        break;
      default:
        if (/[a-z]/.test(c)) {
          units.push({ sounds: [c], vowel: false });
        }
    }
  }
  return units;
}

interface Syllable {
  /** Index range in the unit list. */
  nucleus: number;
}

/**
 * Groups vowels into syllable nuclei (diphthongs stay together, strong + strong and accented weak
 * vowels split), turns unstressed i/u next to a vowel into glides, and returns the nucleus index of
 * every syllable.
 */
function syllables(units: Unit[]): Syllable[] {
  const result: Syllable[] = [];
  let i = 0;
  while (i < units.length) {
    if (!units[i].vowel) {
      i += 1;
      continue;
    }
    // A run of vowels: split it into nuclei.
    let end = i;
    while (end + 1 < units.length && units[end + 1].vowel) {
      end += 1;
    }
    let start = i;
    while (start <= end) {
      const a = units[start];
      const b = start + 1 <= end ? units[start + 1] : null;
      const weakA = !STRONG.has(a.letter!) && !a.accent;
      const weakB = b ? !STRONG.has(b.letter!) && !b.accent : false;
      if (b && (weakA || weakB) && !(STRONG.has(a.letter!) && STRONG.has(b.letter!))) {
        // Diphthong (or triphthong): the strong or accented vowel is the nucleus.
        const c = start + 2 <= end ? units[start + 2] : null;
        const weakC = c ? !STRONG.has(c.letter!) && !c.accent : false;
        if (c && weakA && !weakB && weakC) {
          result.push({ nucleus: start + 1 });
          start += 3;
        } else {
          // Two weak vowels (ui, iu): the second one carries the syllable.
          result.push({ nucleus: weakA ? start + 1 : start });
          start += 2;
        }
      } else {
        result.push({ nucleus: start });
        start += 1;
      }
    }
    i = end + 1;
  }
  return result;
}

/** Phonemes of one word (b/d/g still as B/D/G), with stress marks before stressed vowels. */
function wordPhonemes(word: string, stress: 'full' | 'weak' | 'none'): string[] {
  // Adverbs in -mente keep the stress of the adjective and add their own.
  const mente = word.match(/^(.{3,})mente$/);
  if (mente && stress === 'full') {
    return [...wordPhonemes(mente[1], 'full'), ...wordPhonemes('mente', 'full')];
  }
  const units = wordUnits(word);
  const syl = syllables(units);
  if (syl.length === 0) {
    return units.flatMap((unit) => unit.sounds);
  }
  // Primary stress: a written accent, else penultimate if the word ends in a vowel, n or s.
  let primary = syl.findIndex((s) => units[s.nucleus].accent);
  if (primary === -1) {
    const last = word[word.length - 1];
    const vowelEnd = /[aeiouyns]$/.test(word) && !(last === 'y' && syl.length > 0 && word.length > 1 && !/[aeiou]y$/.test(word));
    primary = syl.length === 1 ? 0 : vowelEnd ? syl.length - 2 : syl.length - 1;
    if (/[aeiou]y$/.test(word)) {
      // Final y is a glide of the last syllable (estoy, Paraguay): stress on it.
      primary = syl.length - 1;
    }
  }
  const nuclei = new Set(syl.map((s) => s.nucleus));
  /**
   * A weak vowel before the nucleus that espeak still says as a vowel: i after the trill r or a
   * consonant + l (corriendo, amplia), u after r or l (ruido, luego). It does not move the main
   * stress, but it counts as a syllable for the secondary one.
   */
  const keptVowel = (index: number) => {
    const unit = units[index];
    if (!unit?.vowel || nuclei.has(index) || !nuclei.has(index + 1)) {
      return false;
    }
    const previous = units[index - 1]?.sounds[0];
    if (unit.letter === 'i') {
      return previous === 'r' || (previous === 'l' && units[index - 2] !== undefined && !units[index - 2].vowel);
    }
    return unit.letter === 'u' && (previous === 'r' || previous === 'ɾ' || previous === 'l');
  };
  const marks = new Map<number, string>();
  if (stress === 'weak') {
    marks.set(syl[primary].nucleus, 'ˌ');
  } else if (stress === 'full') {
    marks.set(syl[primary].nucleus, 'ˈ');
    // Secondary stress every other syllable from the start, at least two before the primary.
    const expanded = units.map((_, index) => index).filter((index) => nuclei.has(index) || keptVowel(index));
    const primaryAt = expanded.indexOf(syl[primary].nucleus);
    for (let position = 0; position <= primaryAt - 2; position += 2) {
      if (nuclei.has(expanded[position])) {
        marks.set(expanded[position], 'ˌ');
      }
    }
  }
  const out: string[] = [];
  units.forEach((unit, index) => {
    if (!unit.vowel) {
      out.push(...unit.sounds);
      return;
    }
    if (nuclei.has(index)) {
      const mark = marks.get(index);
      if (mark) {
        // The stress mark goes before the vowel, after any glide.
        out.push(mark);
      }
      // Stressed e before n + consonant is open (ˈɛnte).
      const nextUnit = units[index + 1];
      const afterNext = units[index + 2];
      const open = unit.letter === 'e' && mark === 'ˈ' && nextUnit?.sounds[0] === 'n' && afterNext && ['t', 'D', 's', 'θ'].includes(afterNext.sounds[0]) && word !== 'mente';
      out.push(open ? 'ɛ' : unit.letter!);
      // Accented i before another vowel: a short glide (día -> ˈiʲa).
      if (unit.accent && (unit.letter === 'i' || unit.letter === 'u') && units[index + 1]?.vowel) {
        if (unit.letter === 'i') {
          out.push('ʲ');
        }
      }
      return;
    }
    // A glide: before the nucleus it is j/w, after it ɪ/w (falling diphthong).
    const before = units[index + 1]?.vowel && nuclei.has(index + 1);
    const kept = keptVowel(index);
    if (unit.letter === 'i') {
      out.push(kept ? 'i' : before ? 'j' : 'ɪ');
      if (kept) {
        out.push('ʲ');
      }
    } else if (unit.letter === 'u') {
      out.push(kept ? 'u' : before ? 'w' : 'ʊ');
    } else {
      out.push(unit.letter!);
    }
  });
  return out;
}

const VOICED_PREV = new Set(['m', 'n', 'ɲ', 'ŋ']);

/** Soft b/d/g, nasal assimilation and the trill after n/l/s, across word boundaries. */
function connect(phones: string[]) {
  const out: string[] = [];
  const isBoundary = (symbol: string | undefined) => symbol === undefined || /[,.;:!?|]/.test(symbol);
  const previousSound = (index: number) => {
    for (let i = index - 1; i >= 0; i -= 1) {
      const symbol = phones[i];
      if (symbol === ' ' || symbol === 'ˈ' || symbol === 'ˌ') {
        continue;
      }
      return symbol;
    }
    return undefined;
  };
  for (let i = 0; i < phones.length; i += 1) {
    const symbol = phones[i];
    const prev = previousSound(i);
    const wordStart = phones[i - 1] === ' ' || i === 0;
    const wordEnd = phones[i + 1] === undefined || phones[i + 1] === ' ' || /[,.;:!?]/.test(phones[i + 1]);
    // Before a consonant (subtítulos, obtener) b stays a stop.
    const beforeConsonant = phones[i + 1] !== undefined && /^[ptksfxmnʃ]$/.test(phones[i + 1]);
    if (symbol === 'B') {
      out.push(isBoundary(prev) || VOICED_PREV.has(prev ?? '') || wordEnd || beforeConsonant ? 'b' : 'β');
    } else if (symbol === 'D') {
      out.push(isBoundary(prev) || VOICED_PREV.has(prev ?? '') || prev === 'l' || wordEnd ? 'd' : 'ð');
    } else if (symbol === 'G') {
      out.push(isBoundary(prev) || VOICED_PREV.has(prev ?? '') || wordEnd ? 'ɡ' : 'ɣ');
    } else if (symbol === 'ɾ' && wordStart) {
      out.push('r');
    } else {
      out.push(symbol);
    }
  }
  // n before b/p/m -> m; before g or j -> ŋ (skipping spaces and stress marks).
  for (let i = 0; i < out.length; i += 1) {
    if (out[i] !== 'n') {
      continue;
    }
    let j = i + 1;
    let crossesWord = false;
    while (out[j] === ' ' || out[j] === 'ˈ' || out[j] === 'ˌ') {
      crossesWord ||= out[j] === ' ';
      j += 1;
    }
    if (out[j] === 'b' || out[j] === 'p' || (out[j] === 'm' && !crossesWord)) {
      out[i] = 'm';
    } else if (out[j] === 'ɡ' || out[j] === 'ɣ' || out[j] === 'x') {
      out[i] = 'ŋ';
    }
  }
  return out;
}

/** Splits text into sentences (Piper speaks each one on its own). */
export function splitSentences(text: string) {
  // A dot between digits (12.5) does not end a sentence.
  return (text.match(/(?:\d\.\d|[^.!?…])+[.!?…]*/g) ?? []).map((sentence) => sentence.trim()).filter((sentence) => /[\p{L}\d]/u.test(sentence));
}

/** Sentences with whether each one closes a paragraph (a blank line, or a line break, after it). */
export function splitSentencesWithBreaks(text: string) {
  const paragraphs = text.split(/\n\s*\n|\n/).filter((paragraph) => paragraph.trim());
  return paragraphs.flatMap((paragraph, paragraphIndex) => {
    const sentences = splitSentences(paragraph);
    return sentences.map((sentence, index) => ({ sentence, paragraphEnd: index === sentences.length - 1 && paragraphIndex < paragraphs.length - 1 }));
  });
}

/** One sentence to phoneme symbols (stress marks included). */
export function sentencePhonemes(sentence: string): string[] {
  const text = normalizeSpanishText(sentence.replace(/(\d)\s*[:x]\s*(\d)/g, '$1 $2')).replace(/[¿¡«»"“”]/g, ' ').replace(/[()[\]]/g, ' | ').replace(/[—–]/g, ',').replace(/…/g, '.');
  // Words, punctuation and pauses (parentheses); all-caps or vowel-less tokens are spelled.
  const raw = text.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+|[,.;:!?|]/g) ?? [];
  const spelled = new Set<number>();
  const tokens = raw.map((token, index) => {
    const lower = token.toLowerCase();
    if (/[a-zñ]/i.test(token) && ((token.length > 1 && token === token.toUpperCase() && token.length <= 5) || (!/[aeiouáéíóúüy]/.test(lower) && lower.length <= 5))) {
      spelled.add(index);
    }
    return lower;
  });
  const words = tokens.filter((token) => /[a-z]/i.test(token));
  const phones: string[] = [];
  tokens.forEach((token, index) => {
    if (/[,.;:!?|]/.test(token)) {
      phones.push(token);
      return;
    }
    if (spelled.has(index)) {
      if (phones.length > 0 && phones[phones.length - 1] !== ' ') {
        phones.push(' ');
      }
      phones.push(...spelledPhonemes(token));
      return;
    }
    if (phones.length > 0 && phones[phones.length - 1] !== ' ') {
      phones.push(' ');
    }
    const stress = words.length === 1 ? 'full' : UNSTRESSED.has(token) ? 'none' : WEAK_STRESS.has(token) ? 'weak' : 'full';
    phones.push(...wordPhonemes(token, stress));
    // "y" before a word that starts with a vowel: a glide joins them (editar y exportar).
    if (token === 'y' && /^h?[aeiouáéíóú]/.test(tokens[index + 1] ?? '')) {
      phones.push('ʲ');
    }
    if (/[,;:]/.test(tokens[index + 1] ?? '')) {
      return;
    }
  });
  const joined = connect(phones)
    .filter((symbol) => symbol !== '|')
    .filter((symbol, index, list) => !(symbol === ' ' && (list[index - 1] === ' ' || index === 0)));
  // Spaces after punctuation, as espeak writes them (", " but nothing after the final mark).
  const out: string[] = [];
  joined.forEach((symbol, index) => {
    out.push(symbol);
    if (/[,;:]/.test(symbol) && joined[index + 1] !== ' ' && index < joined.length - 1) {
      out.push(' ');
    }
  });
  return out;
}

/** Text to phoneme symbol lists, one per sentence. */
export type SpanishDialect = 'latam' | 'spain';

export function spanishPhonemes(text: string, dialect: SpanishDialect = 'latam'): string[][] {
  castilian = dialect === 'spain';
  try {
    return splitSentencesWithBreaks(text).map(({ sentence, paragraphEnd }) => (paragraphEnd ? [...sentencePhonemes(sentence), PARAGRAPH_MARK] : sentencePhonemes(sentence)));
  } finally {
    castilian = false;
  }
}


/**
 * When each word of a text spoken by the voice is said, for captions: time is shared by the
 * number of sounds in each word (a comma counts like a short word), with the known pause between
 * sentences. Times are seconds from the start of the audio.
 */
export function estimateWordTimings(text: string, duration: number) {
  const breaks = splitSentencesWithBreaks(text);
  const sentences = breaks.map((entry) => entry.sentence);
  const words: Array<{ text: string; start: number; end: number }> = [];
  if (sentences.length === 0 || duration <= 0) {
    return words;
  }
  // The same pauses the voice worker puts between sentences (pauses.ts).
  const pauses = breaks.slice(0, -1).map((entry, index) => pauseAfter(closingMark(entry.sentence), entry.paragraphEnd, index));
  const speaking = Math.max(0.1, duration - pauses.reduce((sum, pause) => sum + pause, 0));
  const plan = sentences.map((sentence) =>
    sentence
      .split(/\s+/)
      .filter((word) => /[\p{L}\d]/u.test(word))
      .map((word) => ({ word, weight: Math.max(1, sentencePhonemes(word).filter((symbol) => /\p{L}/u.test(symbol)).length) + (/[,;:]$/.test(word) ? 3 : 0) })),
  );
  const total = plan.flat().reduce((sum, entry) => sum + entry.weight, 0);
  let time = 0;
  plan.forEach((sentence, index) => {
    if (index > 0) {
      time += pauses[index - 1];
    }
    for (const entry of sentence) {
      const length = (entry.weight / total) * speaking;
      words.push({ text: entry.word.replace(/^[¿¡"«(]+|[.,;:!?"»)…]+$/g, ''), start: time, end: time + length });
      time += length;
    }
  });
  return words;
}
