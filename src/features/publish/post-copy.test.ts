import { describe, expect, it } from 'vitest';
import { cleanHashtags, postCopyFile, postsFor } from './post-copy';

describe('post copy per network', () => {
  it('cleans hashtags and fits each network', () => {
    expect(cleanHashtags(['ia', '#IA', ' video corto ', '#', 'Claude!'])).toEqual(['#ia', '#videocorto', '#Claude']);
    const posts = postsFor({ title: 'Crea videos con IA gratis', description: 'Paso a paso, sin camara.', hashtags: ['ia', 'reels', 'tiktok', 'claude', 'gemini', 'video', 'gratis'] });
    expect(posts.map((post) => post.network)).toEqual(['youtube', 'tiktok', 'instagram']);
    expect(posts[0].title).toBe('Crea videos con IA gratis #Shorts');
    expect(posts[2].text.match(/#/g)).toHaveLength(5);
    expect(postsFor({ title: 'x'.repeat(200), description: '', hashtags: [] })[0].title!.length).toBeLessThanOrEqual(100);
    expect(postCopyFile({ title: 'Hola', description: 'Chao', hashtags: ['a'] })).toContain('== TikTok ==');
  });
});
