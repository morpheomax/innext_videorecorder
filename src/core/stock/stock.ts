/**
 * Free stock video search for reels made from text: Pexels (free API key of the user, Pexels
 * License: free to use, no attribution required) and Wikimedia Commons (no key; each file has its
 * own Creative Commons license and usually needs a credit). Requests go from the user's browser
 * straight to each library; nothing passes through our servers.
 */

export type StockProvider = 'pexels' | 'commons';
export type StockOrientation = 'portrait' | 'landscape' | 'square';

export interface StockVideo {
  /** "pexels:123" or "commons:File:Name.webm". */
  id: string;
  provider: StockProvider;
  title: string;
  author: string;
  /** Page of the video in its library. */
  pageUrl: string;
  /** File to download (mp4 or webm). */
  fileUrl: string;
  width: number;
  height: number;
  duration: number;
  thumbnail?: string;
  license: string;
  /** Whether the license asks to credit the author. */
  creditRequired: boolean;
}

export interface StockSearch {
  query: string;
  orientation?: StockOrientation;
  minDuration?: number;
  limit?: number;
}

const PEXELS_KEY = 'studio-recorder:pexels-key';

/** The user's own Pexels key, kept only in this browser. */
export function getPexelsKey() {
  try {
    return localStorage.getItem(PEXELS_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setPexelsKey(key: string) {
  try {
    if (key.trim()) {
      localStorage.setItem(PEXELS_KEY, key.trim());
    } else {
      localStorage.removeItem(PEXELS_KEY);
    }
  } catch {
    // Private mode: the key lasts until the page closes.
  }
}

function orientationOf(width: number, height: number): StockOrientation {
  const ratio = width / Math.max(1, height);
  return ratio > 1.15 ? 'landscape' : ratio < 0.87 ? 'portrait' : 'square';
}

interface PexelsFile {
  link: string;
  width: number | null;
  height: number | null;
  file_type: string;
  quality: string | null;
}

interface PexelsVideo {
  id: number;
  url: string;
  width: number;
  height: number;
  duration: number;
  image: string;
  user: { name: string };
  video_files: PexelsFile[];
}

/** The mp4 closest to 1080 px on its short side, without going far above it. */
export function pickPexelsFile(files: PexelsFile[]) {
  const mp4 = files.filter((file) => file.file_type === 'video/mp4' && file.width && file.height);
  const short = (file: PexelsFile) => Math.min(file.width ?? 0, file.height ?? 0);
  const fitting = mp4.filter((file) => short(file) <= 1080).sort((a, b) => short(b) - short(a));
  return fitting[0] ?? mp4.sort((a, b) => short(a) - short(b))[0] ?? null;
}

async function searchPexels(search: StockSearch, key: string): Promise<StockVideo[]> {
  const params = new URLSearchParams({ query: search.query, per_page: String(Math.min(30, (search.limit ?? 8) * 2)), size: 'medium' });
  if (search.orientation) {
    params.set('orientation', search.orientation);
  }
  const response = await fetch(`https://api.pexels.com/videos/search?${params}`, { headers: { Authorization: key } });
  if (response.status === 401 || response.status === 403) {
    throw new Error('La API key de Pexels no es valida. Revisala en Medios → Videos de stock.');
  }
  if (!response.ok) {
    throw new Error(`Pexels respondio ${response.status}.`);
  }
  const body = (await response.json()) as { videos?: PexelsVideo[] };
  return (body.videos ?? []).flatMap((video): StockVideo[] => {
    const file = pickPexelsFile(video.video_files);
    if (!file) {
      return [];
    }
    return [
      {
        id: `pexels:${video.id}`,
        provider: 'pexels',
        title: decodeURIComponent(video.url.split('/').filter(Boolean).pop() ?? `video ${video.id}`).replace(/-\d+$/, '').replace(/-/g, ' '),
        author: video.user.name,
        pageUrl: video.url,
        fileUrl: file.link,
        width: file.width ?? video.width,
        height: file.height ?? video.height,
        duration: video.duration,
        thumbnail: video.image,
        license: 'Pexels License',
        creditRequired: false,
      },
    ];
  });
}

interface CommonsPage {
  title: string;
  videoinfo?: Array<{
    url: string;
    descriptionurl: string;
    width: number;
    height: number;
    duration?: number;
    thumburl?: string;
    extmetadata?: Record<string, { value: string } | undefined>;
    derivatives?: Array<{ src: string; type: string; width: number; height: number; transcodekey?: string }>;
  }>;
}

const stripHtml = (value: string | undefined) => (value ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

async function searchCommons(search: StockSearch): Promise<StockVideo[]> {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    origin: '*',
    generator: 'search',
    gsrsearch: `${search.query} filetype:video`,
    gsrnamespace: '6',
    gsrlimit: String(Math.min(30, (search.limit ?? 8) * 3)),
    prop: 'videoinfo',
    viprop: 'url|size|extmetadata|derivatives',
    viurlwidth: '480',
  });
  const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`);
  if (!response.ok) {
    throw new Error(`Wikimedia Commons respondio ${response.status}.`);
  }
  const body = (await response.json()) as { query?: { pages?: Record<string, CommonsPage> } };
  return Object.values(body.query?.pages ?? {}).flatMap((page): StockVideo[] => {
    const info = page.videoinfo?.[0];
    if (!info) {
      return [];
    }
    // A browser-friendly transcode (WebM VP9 or MP4) up to 1080p, else the original.
    const derivatives = (info.derivatives ?? []).filter((entry) => /^video\/(webm|mp4)\b/.test(entry.type) && !/mp4v/.test(entry.type) && entry.height <= 1080 && entry.height >= 240);
    const best = derivatives.sort((a, b) => b.height - a.height)[0];
    // Without a WebM/MP4 version the original must be one (Theora .ogv does not play in Chrome).
    if (!best && !/\.(webm|mp4)$/i.test(info.url)) {
      return [];
    }
    const meta = info.extmetadata ?? {};
    const license = stripHtml(meta.LicenseShortName?.value) || 'Ver la pagina del archivo';
    return [
      {
        id: `commons:${page.title}`,
        provider: 'commons',
        title: stripHtml(meta.ObjectName?.value) || page.title.replace(/^File:/, '').replace(/\.\w+$/, ''),
        author: commonsAuthor(stripHtml(meta.Artist?.value)),
        pageUrl: info.descriptionurl,
        fileUrl: best?.src ?? info.url,
        width: best?.width ?? info.width,
        height: best?.height ?? info.height,
        duration: info.duration ?? Number(meta.Duration?.value ?? 0),
        thumbnail: info.thumburl,
        license,
        creditRequired: !/public domain|cc0|pd/i.test(license),
      },
    ];
  });
}

/** Searches the libraries available (Pexels with the user's key first, then Commons). */
export async function searchStockVideos(search: StockSearch, provider?: StockProvider): Promise<StockVideo[]> {
  const key = getPexelsKey();
  const order: StockProvider[] = provider ? [provider] : key ? ['pexels', 'commons'] : ['commons'];
  const limit = search.limit ?? 8;
  const minDuration = search.minDuration ?? 0;
  const results: StockVideo[] = [];
  const errors: string[] = [];
  for (const source of order) {
    try {
      if (source === 'pexels' && !key) {
        throw new Error('Para buscar en Pexels agrega tu API key gratis en Medios → Videos de stock.');
      }
      const found = source === 'pexels' ? await searchPexels(search, key) : await searchCommons(search);
      results.push(...found.filter((video) => video.duration >= minDuration && (!search.orientation || source === 'pexels' || orientationOf(video.width, video.height) === search.orientation || search.orientation === 'portrait')));
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
    if (results.length >= limit) {
      break;
    }
  }
  if (results.length === 0 && errors.length > 0) {
    throw new Error(errors.join(' '));
  }
  return results.slice(0, limit);
}

/** Text to credit a stock video (for the video description). */
/** Commons authors sometimes write "me", "self" or "own work": the credit then names the file page's author generically. */
export function commonsAuthor(artist: string | undefined) {
  const name = (artist ?? '').trim();
  return !name || /^(me|myself|self|i|yo|own work|trabajo propio|unknown|desconocido)$/i.test(name) ? 'autor en Wikimedia Commons' : name;
}

export function stockCredit(video: Pick<StockVideo, 'title' | 'author' | 'license' | 'pageUrl' | 'provider'>) {
  const library = video.provider === 'pexels' ? 'Pexels' : 'Wikimedia Commons';
  return `"${video.title}" de ${video.author} (${library}, ${video.license}) ${video.pageUrl}`;
}
