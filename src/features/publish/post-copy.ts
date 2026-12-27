/**
 * Text to publish a video on each network (title, caption, hashtags), within each one's limits.
 * Written by the user's AI (or the user); this only formats and trims it.
 */

export interface PostCopy {
  title: string;
  description: string;
  hashtags: string[];
}

export interface NetworkPost {
  network: 'youtube' | 'tiktok' | 'instagram';
  label: string;
  title?: string;
  text: string;
}

/** "#tag" without spaces or accents trouble; empty ones dropped; no repeats. */
export function cleanHashtags(tags: string[]) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags) {
    const word = tag.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');
    const key = word.toLowerCase();
    if (word && !seen.has(key)) {
      seen.add(key);
      out.push(`#${word}`);
    }
  }
  return out;
}

function cut(text: string, max: number) {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** Posts for YouTube Shorts (title up to 100 with #Shorts), TikTok and Instagram (3–5 hashtags work best). */
export function postsFor(copy: PostCopy): NetworkPost[] {
  const tags = cleanHashtags(copy.hashtags);
  const title = copy.title.trim();
  const description = copy.description.trim();
  const shortsTitle = /#shorts/i.test(title) ? cut(title, 100) : `${cut(title, 100 - 8)} #Shorts`;
  return [
    { network: 'youtube', label: 'YouTube Shorts', title: shortsTitle, text: cut([description, tags.slice(0, 15).join(' ')].filter(Boolean).join('\n\n'), 5000) },
    { network: 'tiktok', label: 'TikTok', text: cut([`${title}. ${description}`.trim(), tags.slice(0, 6).join(' ')].filter(Boolean).join('\n\n'), 2200) },
    { network: 'instagram', label: 'Instagram Reels', text: cut([title, description, tags.slice(0, 5).join(' ')].filter(Boolean).join('\n\n'), 2200) },
  ];
}

/** A plain text file with every network's post, ready to copy. */
export function postCopyFile(copy: PostCopy) {
  return postsFor(copy)
    .map((post) => [`== ${post.label} ==`, post.title ? `Titulo: ${post.title}` : null, post.text].filter(Boolean).join('\n'))
    .join('\n\n');
}
