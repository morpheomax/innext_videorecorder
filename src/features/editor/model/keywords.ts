/**
 * Keyword captions: words that stay marked in a colored box while the caption is on screen,
 * as in explainer shorts ("this is the KEY idea"). Matching ignores case, accents and punctuation.
 */

/** Spanish and English words that are never the key word of a caption. */
const STOPWORDS = new Set(
  (
    'el la los las un una unos unas lo al del de en y o u a ante bajo con contra desde hacia hasta para por segun sin sobre tras que se su sus mi mis tu tus es son fue era ser estar esta este esto estos estas ese esa eso esos esas aqui alli ya no si mas muy pero como cuando donde cual quien porque pues tambien solo hay tiene tienen hace hacer puede pueden todo toda todos todas nos les le me te yo ella ellos ellas usted ustedes nuestro nuestra vez cada otro otra mismo asi entonces ahora luego despues antes bien mejor menos ' +
    'the a an and or of to in on at for with from by is are was were be been it its this that these those you your we our they their he she his her i my me as but not no so if then than there here what which who how when where why can will just about into out up do does did have has had'
  )
    .split(' ')
    .filter(Boolean),
);

/** The form a word is matched by: lower case, no accents, no punctuation. */
export function keywordKey(text: string) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Keys of the words to mark, from words or phrases ("inteligencia artificial" marks both words). */
export function keywordKeys(keywords: string[] | undefined) {
  const keys = new Set<string>();
  for (const entry of keywords ?? []) {
    for (const word of entry.split(/\s+/)) {
      const key = keywordKey(word);
      if (key) {
        keys.add(key);
      }
    }
  }
  return keys;
}

function score(word: string) {
  const key = keywordKey(word);
  if (!key || STOPWORDS.has(key)) {
    return -1;
  }
  // Numbers and figures are what viewers remember; then long, specific words.
  const digits = /\d/.test(key) ? 20 : 0;
  return key.length < 4 && !digits ? -1 : digits + key.length;
}

/**
 * The key word of each caption: a number if there is one, else its longest meaningful word.
 * Captions with only short or common words get none.
 */
export function pickKeywords(captions: string[]) {
  const picked: string[] = [];
  for (const text of captions) {
    let best = '';
    let bestScore = -1;
    for (const word of text.split(/\s+/)) {
      const value = score(word);
      if (value > bestScore) {
        best = word;
        bestScore = value;
      }
    }
    if (bestScore > 0) {
      picked.push(keywordKey(best));
    }
  }
  return [...new Set(picked)];
}

/** Ink that reads on a box color: dark on light boxes, white on dark ones. */
export function keywordInk(color: string) {
  const hex = color.trim().replace('#', '');
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    return '#111827';
  }
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.55 ? '#111827' : '#ffffff';
}

export const DEFAULT_KEYWORD_COLOR = '#facc15';
