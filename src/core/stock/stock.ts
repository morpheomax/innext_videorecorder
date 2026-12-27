import { t } from '../../i18n';
/**
 * Free stock video search for reels made from text. Every request goes from the user's browser
 * straight to each library; nothing passes through our servers, and keys are the user's own:
 * - Pixabay: free API key of the user (instant on sign-up), Content License: free, no credit
 *   required. Its terms ask to cache requests for 24 hours, so searches are cached here.
 * - Pexels: free API key of the user. Pexels paused new keys in late 2026; keys already issued
 *   keep working.
 * - Wikimedia Commons: no key; each file has its own Creative Commons license (credit usually).
 * - NASA Image and Video Library: no key; NASA media is generally not copyrighted (credit NASA).
 */

export type StockProvider = 'pixabay' | 'pexels' | 'commons' | 'nasa';
export type StockOrientation = 'portrait' | 'landscape' | 'square';

export interface StockVideo {
  /** "pixabay:123", "pexels:123", "commons:File:Name.webm" or "nasa:<nasa_id>". */
  id: string;
  provider: StockProvider;
  title: string;
  author: string;
  /** Page of the video in its library. */
  pageUrl: string;
  /** File to download (mp4 or webm). */
  fileUrl: string;
  /** Other renditions to try when `fileUrl` is missing (NASA does not list them in its search). */
  alternateUrls?: string[];
  width: number;
  height: number;
  /** Seconds; 0 when the library does not say (NASA). */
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
  /** Longer videos are skipped (talks and documentaries are not shots). Unknown lengths pass. */
  maxDuration?: number;
  limit?: number;
}

export type KeyedProvider = 'pixabay' | 'pexels';

const KEY_STORAGE: Record<KeyedProvider, string> = {
  pixabay: 'studio-recorder:pixabay-key',
  pexels: 'studio-recorder:pexels-key',
};
const memoryKeys: Partial<Record<KeyedProvider, string>> = {};

/** The user's own key for a library, kept only in this browser. */
export function getStockKey(provider: KeyedProvider) {
  try {
    return localStorage.getItem(KEY_STORAGE[provider]) ?? memoryKeys[provider] ?? '';
  } catch {
    return memoryKeys[provider] ?? '';
  }
}

export function setStockKey(provider: KeyedProvider, key: string) {
  const value = key.trim();
  memoryKeys[provider] = value;
  try {
    if (value) {
      localStorage.setItem(KEY_STORAGE[provider], value);
    } else {
      localStorage.removeItem(KEY_STORAGE[provider]);
    }
  } catch {
    // Private mode: the key lasts until the page closes.
  }
}

export const getPexelsKey = () => getStockKey('pexels');
export const setPexelsKey = (key: string) => setStockKey('pexels', key);
export const getPixabayKey = () => getStockKey('pixabay');
export const setPixabayKey = (key: string) => setStockKey('pixabay', key);

const CACHE_PREFIX = 'studio-recorder:stock-cache:';
const CACHE_MS = 24 * 60 * 60 * 1000;

/** Search results cached for 24 h (Pixabay requires it; it also spares every library repeat queries). */
function readCache(key: string): StockVideo[] | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) {
      return null;
    }
    const entry = JSON.parse(raw) as { at: number; videos: StockVideo[] };
    if (Date.now() - entry.at > CACHE_MS || !Array.isArray(entry.videos)) {
      localStorage.removeItem(CACHE_PREFIX + key);
      return null;
    }
    return entry.videos;
  } catch {
    return null;
  }
}

function writeCache(key: string, videos: StockVideo[]) {
  try {
    // Old entries go first so the cache never grows without bound.
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const name = localStorage.key(index);
      if (name?.startsWith(CACHE_PREFIX)) {
        const entry = JSON.parse(localStorage.getItem(name) ?? '{}') as { at?: number };
        if (!entry.at || Date.now() - entry.at > CACHE_MS) {
          localStorage.removeItem(name);
        }
      }
    }
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ at: Date.now(), videos }));
  } catch {
    // A full or blocked storage only means no cache.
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
    throw new Error(t('La API key de Pexels no es valida. Revisala en Medios → Videos de stock.'));
  }
  if (!response.ok) {
    throw new Error(t('Pexels respondio {status}.', { status: response.status }));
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

interface PixabayRendition {
  url: string;
  width: number;
  height: number;
  size?: number;
  thumbnail?: string;
}

interface PixabayHit {
  id: number;
  pageURL: string;
  tags: string;
  duration: number;
  user: string;
  videos: Partial<Record<'large' | 'medium' | 'small' | 'tiny', PixabayRendition>>;
}

/** The rendition closest to 1080 px on its short side, without going far above it. */
export function pickPixabayFile(videos: PixabayHit['videos']) {
  const renditions = Object.values(videos).filter((entry): entry is PixabayRendition => Boolean(entry?.url && entry.width && entry.height));
  const short = (entry: PixabayRendition) => Math.min(entry.width, entry.height);
  const fitting = renditions.filter((entry) => short(entry) <= 1080).sort((a, b) => short(b) - short(a));
  return fitting[0] ?? renditions.sort((a, b) => short(a) - short(b))[0] ?? null;
}

export function mapPixabayHit(hit: PixabayHit): StockVideo | null {
  const file = pickPixabayFile(hit.videos ?? {});
  if (!file) {
    return null;
  }
  const tags = (hit.tags ?? '').split(',').map((tag) => tag.trim()).filter(Boolean);
  return {
    id: `pixabay:${hit.id}`,
    provider: 'pixabay',
    title: tags.slice(0, 3).join(', ') || `video ${hit.id}`,
    author: hit.user || 'autor en Pixabay',
    pageUrl: hit.pageURL,
    fileUrl: file.url,
    width: file.width,
    height: file.height,
    duration: hit.duration,
    thumbnail: file.thumbnail ?? hit.videos.tiny?.thumbnail,
    license: 'Pixabay Content License',
    creditRequired: false,
  };
}

async function searchPixabay(search: StockSearch, key: string): Promise<StockVideo[]> {
  const params = new URLSearchParams({ key, q: search.query.slice(0, 100), per_page: String(Math.max(3, Math.min(50, (search.limit ?? 8) * 2))), safesearch: 'true' });
  const response = await fetch(`https://pixabay.com/api/videos/?${params}`);
  if (response.status === 400 || response.status === 401 || response.status === 403) {
    const text = await response.text().catch(() => '');
    throw new Error(/key/i.test(text) ? t('La API key de Pixabay no es valida. Revisala en Medios → Videos de stock.') : t('Pixabay rechazo la busqueda ({status}).', { status: response.status }));
  }
  if (response.status === 429) {
    throw new Error(t('Pixabay pide esperar un minuto (limite de busquedas).'));
  }
  if (!response.ok) {
    throw new Error(t('Pixabay respondio {status}.', { status: response.status }));
  }
  const body = (await response.json()) as { hits?: PixabayHit[] };
  return (body.hits ?? []).flatMap((hit) => {
    const video = mapPixabayHit(hit);
    return video ? [video] : [];
  });
}

interface NasaItem {
  data?: Array<{ nasa_id: string; title?: string; center?: string; secondary_creator?: string; photographer?: string; media_type?: string }>;
  links?: Array<{ href: string; rel?: string; render?: string }>;
}

/**
 * NASA keeps renditions next to each other. Small first (a 4-minute talk is ~45 MB), then medium
 * and mobile; never the original (often hundreds of MB).
 */
export function nasaFileUrls(nasaId: string) {
  const id = encodeURIComponent(nasaId);
  return ['small', 'medium', 'mobile'].map((size) => `https://images-assets.nasa.gov/video/${id}/${id}~${size}.mp4`);
}

export function mapNasaItem(item: NasaItem): StockVideo | null {
  const data = item.data?.[0];
  if (!data?.nasa_id || (data.media_type && data.media_type !== 'video')) {
    return null;
  }
  const [fileUrl, ...alternateUrls] = nasaFileUrls(data.nasa_id);
  const author = (data.secondary_creator || data.photographer || '').trim();
  return {
    id: `nasa:${data.nasa_id}`,
    provider: 'nasa',
    title: (data.title || data.nasa_id).trim().slice(0, 120),
    author: author ? `NASA (${author.slice(0, 80)})` : data.center ? `NASA ${data.center}` : 'NASA',
    pageUrl: `https://images.nasa.gov/details/${encodeURIComponent(data.nasa_id)}`,
    fileUrl,
    alternateUrls,
    // The search gives neither size nor length; NASA videos are mostly 16:9 landscape.
    width: 1280,
    height: 720,
    duration: 0,
    thumbnail: item.links?.find((link) => link.render === 'image')?.href.replace(/^http:/, 'https:'),
    license: t('NASA (sin copyright en EE. UU.; no implica respaldo de la NASA)'),
    creditRequired: false,
  };
}

async function searchNasa(search: StockSearch): Promise<StockVideo[]> {
  const params = new URLSearchParams({ q: search.query, media_type: 'video', page_size: String(Math.min(30, (search.limit ?? 8) * 2)) });
  const response = await fetch(`https://images-api.nasa.gov/search?${params}`);
  if (!response.ok) {
    throw new Error(t('La biblioteca de la NASA respondio {status}.', { status: response.status }));
  }
  const body = (await response.json()) as { collection?: { items?: NasaItem[] } };
  return (body.collection?.items ?? []).flatMap((item) => {
    const video = mapNasaItem(item);
    return video ? [video] : [];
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
    throw new Error(t('Wikimedia Commons respondio {status}.', { status: response.status }));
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
    const license = stripHtml(meta.LicenseShortName?.value) || t('Ver la pagina del archivo');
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

/** The libraries searched, in order: those with the user's keys first, then the free ones. */
export function stockSearchOrder(keys: Partial<Record<KeyedProvider, string>>): StockProvider[] {
  return [...(keys.pixabay ? (['pixabay'] as const) : []), ...(keys.pexels ? (['pexels'] as const) : []), 'commons', 'nasa'];
}

async function searchProvider(source: StockProvider, search: StockSearch, keys: Partial<Record<KeyedProvider, string>>) {
  if (source === 'pixabay' || source === 'pexels') {
    const key = keys[source];
    if (!key) {
      throw new Error(source === 'pixabay' ? t('Para buscar en Pixabay agrega tu API key gratis en Medios → Videos de stock.') : t('Para buscar en Pexels agrega tu API key en Medios → Videos de stock.'));
    }
    return source === 'pixabay' ? searchPixabay(search, key) : searchPexels(search, key);
  }
  return source === 'nasa' ? searchNasa(search) : searchCommons(search);
}

const QUERY_FILLER = new Set(['the', 'and', 'with', 'for', 'from', 'into', 'over', 'close', 'shot', 'view', 'video', 'footage', 'slow', 'motion', 'up']);

/**
 * Whether an archive video (Commons, NASA) is about the query: its title shares a word with it
 * (the first 5 letters, so "pouring" matches "pour", "coffee" matches "coffees"). Archive search
 * also matches descriptions and categories, which brings unrelated clips; stock libraries are
 * tagged by shot and are trusted as they come.
 */
export function relevantArchiveVideo(title: string, query: string) {
  const stem = (word: string) => word.slice(0, 5);
  const words = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((word) => word.length >= 3);
  const wanted = new Set(words(query).filter((word) => !QUERY_FILLER.has(word)).map(stem));
  return wanted.size === 0 || words(title).some((word) => wanted.has(stem(word)));
}

/** Searches the libraries available (the user's keyed libraries first, then Commons and NASA). */
export async function searchStockVideos(search: StockSearch, provider?: StockProvider): Promise<StockVideo[]> {
  const keys = { pixabay: getPixabayKey(), pexels: getPexelsKey() };
  const order: StockProvider[] = provider ? [provider] : stockSearchOrder(keys);
  const limit = search.limit ?? 8;
  const minDuration = search.minDuration ?? 0;
  const results: StockVideo[] = [];
  const errors: string[] = [];
  for (const source of order) {
    try {
      const cacheKey = `${source}|${search.query.trim().toLowerCase()}|${search.orientation ?? ''}|${search.limit ?? 8}`;
      let found = readCache(cacheKey);
      if (!found) {
        found = await searchProvider(source, search, keys);
        writeCache(cacheKey, found);
      }
      results.push(
        ...found.filter(
          (video) =>
            // Unknown lengths (NASA) are checked once downloaded.
            (video.duration === 0 || (video.duration >= minDuration && video.duration <= (search.maxDuration ?? Infinity))) &&
            (!search.orientation || source === 'pexels' || orientationOf(video.width, video.height) === search.orientation || search.orientation === 'portrait') &&
            // Automatic searches (no library chosen) skip archive clips that are not about the query.
            (provider !== undefined || source === 'pixabay' || source === 'pexels' || relevantArchiveVideo(video.title, search.query)),
        ),
      );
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

const MAX_STOCK_BYTES = 250 * 1024 * 1024;

/** Downloads a stock video, trying its other renditions when one is missing. */
export async function downloadStockFile(video: Pick<StockVideo, 'fileUrl' | 'alternateUrls'>): Promise<Blob> {
  let lastStatus = 0;
  for (const url of [video.fileUrl, ...(video.alternateUrls ?? [])]) {
    const response = await fetch(url);
    if (!response.ok) {
      lastStatus = response.status;
      continue;
    }
    const size = Number(response.headers.get('content-length') ?? 0);
    if (size > MAX_STOCK_BYTES) {
      void response.body?.cancel();
      throw new Error(t('El video pesa {v0} MB: elige uno mas corto.', { v0: Math.round(size / 1048576) }));
    }
    return response.blob();
  }
  throw new Error(t('No se pudo descargar el video ({v0}).', { v0: lastStatus || 'sin respuesta' }));
}

/** Text to credit a stock video (for the video description). */
/** Commons authors sometimes write "me", "self" or "own work": the credit then names the file page's author generically. */
export function commonsAuthor(artist: string | undefined) {
  const name = (artist ?? '').trim();
  return !name || /^(me|myself|self|i|yo|own work|trabajo propio|unknown|desconocido)$/i.test(name) ? 'autor en Wikimedia Commons' : name;
}

export const STOCK_LIBRARY_NAMES: Record<StockProvider, string> = {
  pixabay: 'Pixabay',
  pexels: 'Pexels',
  commons: 'Wikimedia Commons',
  nasa: 'NASA Image and Video Library',
};

export function stockCredit(video: Pick<StockVideo, 'title' | 'author' | 'license' | 'pageUrl' | 'provider'>) {
  const library = STOCK_LIBRARY_NAMES[video.provider] ?? video.provider;
  return `"${video.title}" de ${video.author} (${library}, ${video.license}) ${video.pageUrl}`;
}
