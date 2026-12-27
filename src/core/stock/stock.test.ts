import { describe, expect, it, vi } from 'vitest';
import { commonsAuthor, downloadStockFile, mapNasaItem, mapPixabayHit, relevantArchiveVideo, searchStockVideos, stockCredit, stockSearchOrder } from './stock';

describe('archive relevance', () => {
  it('keeps archive clips whose title shares a word with the query', () => {
    expect(relevantArchiveVideo('Morning Espresso Routine', 'coffee cup morning')).toBe(true);
    expect(relevantArchiveVideo('Pouring Coffee Slowly', 'pouring coffee')).toBe(true);
    expect(relevantArchiveVideo('Fish Market Tour - Maldives', 'breakfast table')).toBe(false);
    expect(relevantArchiveVideo('20170403-AMS-PJK-001', 'watering plants garden')).toBe(false);
    expect(relevantArchiveVideo('Anything', 'close up shot')).toBe(true);
  });
});

describe('stock credits', () => {
  it('replaces placeholder Commons authors', () => {
    expect(commonsAuthor('me')).toBe('autor en Wikimedia Commons');
    expect(commonsAuthor(' Own work ')).toBe('autor en Wikimedia Commons');
    expect(commonsAuthor('')).toBe('autor en Wikimedia Commons');
    expect(commonsAuthor('Mostafameraji')).toBe('Mostafameraji');
  });

  it('formats a credit line', () => {
    expect(stockCredit({ title: 'Olas', author: 'Ana', license: 'CC0', pageUrl: 'https://x', provider: 'commons' })).toBe('"Olas" de Ana (Wikimedia Commons, CC0) https://x');
  });
});

describe('stock libraries without Pexels', () => {
  it('searches the keyed libraries first, then the free ones', () => {
    expect(stockSearchOrder({})).toEqual(['commons', 'nasa']);
    expect(stockSearchOrder({ pixabay: 'k' })).toEqual(['pixabay', 'commons', 'nasa']);
    expect(stockSearchOrder({ pixabay: 'k', pexels: 'p' })).toEqual(['pixabay', 'pexels', 'commons', 'nasa']);
  });

  it('picks the Pixabay rendition closest to 1080p', () => {
    const video = mapPixabayHit({
      id: 7,
      pageURL: 'https://pixabay.com/videos/ocean-7/',
      tags: 'ocean, waves, beach, sea',
      duration: 14,
      user: 'Ana',
      videos: {
        large: { url: 'https://cdn.pixabay.com/l.mp4', width: 3840, height: 2160 },
        medium: { url: 'https://cdn.pixabay.com/m.mp4', width: 1920, height: 1080, thumbnail: 'https://cdn.pixabay.com/m.jpg' },
        small: { url: 'https://cdn.pixabay.com/s.mp4', width: 1280, height: 720 },
      },
    });
    expect(video).toMatchObject({ id: 'pixabay:7', provider: 'pixabay', title: 'ocean, waves, beach', fileUrl: 'https://cdn.pixabay.com/m.mp4', width: 1920, height: 1080, duration: 14, creditRequired: false });
    expect(mapPixabayHit({ id: 8, pageURL: '', tags: '', duration: 3, user: '', videos: {} })).toBeNull();
  });

  it('maps NASA items to renditions without the huge original', () => {
    const video = mapNasaItem({ data: [{ nasa_id: 'Earth Rise', title: 'Earthrise', center: 'JSC', media_type: 'video' }], links: [{ href: 'http://images-assets.nasa.gov/x.jpg', render: 'image' }] });
    expect(video?.fileUrl).toBe('https://images-assets.nasa.gov/video/Earth%20Rise/Earth%20Rise~small.mp4');
    expect(video?.alternateUrls?.some((url) => url.includes('~orig'))).toBe(false);
    expect(video).toMatchObject({ provider: 'nasa', author: 'NASA JSC', duration: 0, thumbnail: 'https://images-assets.nasa.gov/x.jpg' });
    expect(mapNasaItem({ data: [{ nasa_id: 'pic', media_type: 'image' }] })).toBeNull();
    expect(stockCredit({ ...video!, title: 'Earthrise' })).toContain('NASA Image and Video Library');
  });

  it('falls back to Commons and NASA, caches the search and tries other renditions', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      get length() {
        return store.size;
      },
      key: (index: number) => [...store.keys()][index] ?? null,
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: string) => {
      calls.push(input);
      if (input.startsWith('https://commons.wikimedia.org')) {
        return new Response(JSON.stringify({ query: { pages: {} } }));
      }
      if (input.startsWith('https://images-api.nasa.gov')) {
        return new Response(JSON.stringify({ collection: { items: [{ data: [{ nasa_id: 'moon', title: 'Moon', media_type: 'video' }] }] } }));
      }
      if (input.includes('~small.mp4')) {
        return new Response('missing', { status: 404 });
      }
      return new Response(new Blob(['video'], { type: 'video/mp4' }));
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const found = await searchStockVideos({ query: 'moon', minDuration: 3 });
      expect(found.map((video) => video.id)).toEqual(['nasa:moon']);
      await searchStockVideos({ query: 'moon', minDuration: 3 });
      expect(calls.filter((url) => url.includes('api')).length).toBe(2);
      const blob = await downloadStockFile(found[0]);
      expect(await blob.text()).toBe('video');
      expect(calls.some((url) => url.includes('~medium.mp4'))).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
