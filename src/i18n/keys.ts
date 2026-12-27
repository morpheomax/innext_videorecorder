/** Finds the Spanish keys passed to t() in source text (for the dictionary test and tooling). */
export function extractKeys(source: string): string[] {
  const keys: string[] = [];
  const pattern = /\b(?:t|msg)\(\s*'((?:[^'\\]|\\.)*)'/g;
  for (const match of source.matchAll(pattern)) {
    keys.push(match[1].replace(/\\'/g, "'").replace(/\\n/g, '\n').replace(/\\\\/g, '\\'));
  }
  return keys;
}
