/**
 * Pauses between sentences of a generated voice. A person pauses longer after a question or at
 * the end of a paragraph than after a colon, and never exactly the same each time, so the pause
 * depends on the closing mark and varies a little from sentence to sentence (deterministically,
 * so captions timed with estimateWordTimings land on the same pauses the voice worker made).
 */

/** Symbol added after the last phoneme of a sentence that closes a paragraph (not spoken). */
export const PARAGRAPH_MARK = '¶';

/** Seconds of silence after a sentence that ends with `mark`. */
export function pauseAfter(mark: string, paragraphEnd: boolean, index: number) {
  const base = paragraphEnd ? 0.65 : mark === '?' || mark === '!' ? 0.4 : mark === ':' || mark === ';' ? 0.25 : 0.32;
  // ±12 %, always the same for the same sentence index.
  const variation = 1 + 0.12 * Math.sin(index * 2.399 + 1.3);
  return Math.round(base * variation * 1000) / 1000;
}

/** The closing mark of a sentence's phonemes or text ('.' when there is none). */
export function closingMark(symbols: readonly string[] | string) {
  const list = typeof symbols === 'string' ? [...symbols.trim()] : symbols;
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const symbol = list[index];
    if (/[.!?;:…]/.test(symbol)) {
      return symbol === '…' ? '.' : symbol;
    }
    if (symbol !== PARAGRAPH_MARK && symbol.trim() !== '' && !/["»”)\]]/.test(symbol)) {
      break;
    }
  }
  return '.';
}

/** Pauses after each sentence but the last, from their phoneme lists. */
export function sentencePauses(sentences: readonly (readonly string[])[]) {
  return sentences.slice(0, -1).map((symbols, index) => pauseAfter(closingMark(symbols), symbols.includes(PARAGRAPH_MARK), index));
}
