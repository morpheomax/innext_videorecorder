/**
 * Kokoro (StyleTTS 2, Apache-2.0) input: one token per IPA character, wrapped in "$". The phonemes
 * come from our own Spanish and English rules (espeak style, like Piper), so no GPL phonemizer is
 * needed; a few symbols are mapped the way kokoro-js maps espeak output.
 */

import { PARAGRAPH_MARK } from './pauses';

/** Characters of the Kokoro-82M v1.0 vocabulary, and their ids (tokenizer.json). */
const VOCAB_CHARS = "$;:,.!?—…\"()“” ̃ʣʥʦʨᵝꭧAIOQSTWYᵊabcdefhijklmnopqrstuvwxyzɑɐɒæβɔɕçɖðʤəɚɛɜɟɡɥɨɪʝɯɰŋɳɲɴøɸθœɹɾɻʁɽʂʃʈʧʊʋʌɣɤχʎʒʔˈˌːʰʲ↓→↗↘ᵻ";
const VOCAB_IDS = [0, 1, 2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 31, 33, 35, 36, 39, 41, 42, 43, 44, 45, 46, 47, 48, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 75, 76, 77, 78, 80, 81, 82, 83, 85, 86, 87, 90, 92, 99, 101, 102, 103, 110, 111, 112, 113, 114, 115, 116, 118, 119, 120, 123, 125, 126, 128, 129, 130, 131, 132, 133, 135, 136, 138, 139, 140, 142, 143, 147, 148, 156, 157, 158, 162, 164, 169, 171, 172, 173, 177];
const VOCAB = new Map([...VOCAB_CHARS].map((char, index) => [char, VOCAB_IDS[index]]));

/** Longest input the model takes, with the two "$". */
export const KOKORO_MAX_TOKENS = 510;

/** Phoneme symbols of one sentence to the text Kokoro reads. */
export function kokoroPhonemeText(symbols: readonly string[], language: 'es' | 'en') {
  let text = symbols.filter((symbol) => symbol !== PARAGRAPH_MARK).join('').replace(/ʲ/g, 'j').replace(/ɬ/g, 'l');
  if (language === 'en') {
    text = text.replace(/r/g, 'ɹ').replace(/x/g, 'k');
  }
  return text.replace(/\s+/g, ' ').trim();
}

/** Token ids for a phoneme text (characters outside the vocabulary are skipped). */
export function kokoroTokens(text: string) {
  const ids = [0];
  for (const char of text) {
    const id = VOCAB.get(char);
    if (id !== undefined) {
      ids.push(id);
    }
  }
  ids.push(0);
  return ids;
}

/** Splits a phoneme text that is too long for one pass at pauses (",;:"), then at spaces. */
export function kokoroChunks(text: string, max = KOKORO_MAX_TOKENS - 2): string[] {
  if ([...text].length <= max) {
    return [text];
  }
  const chars = [...text];
  let cut = -1;
  for (const marks of [/[,;:]/, / /]) {
    for (let index = max; index > max / 3; index -= 1) {
      if (marks.test(chars[index] ?? '')) {
        cut = index + 1;
        break;
      }
    }
    if (cut > 0) {
      break;
    }
  }
  if (cut <= 0) {
    cut = max;
  }
  return [chars.slice(0, cut).join('').trim(), ...kokoroChunks(chars.slice(cut).join('').trim(), max)].filter(Boolean);
}

/** Row of the voice style table (510 x 256) for an input of this many tokens. */
export function kokoroStyleRow(tokenCount: number) {
  return Math.min(Math.max(tokenCount - 2, 0), 509);
}
