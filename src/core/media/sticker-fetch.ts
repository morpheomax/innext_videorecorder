import { t } from '../../i18n';
/** Downloads animated Noto emoji (Lottie JSON) from Google's font CDN, once per session. */
import { notoLottieUrl } from '../../features/editor/model/motion/noto-emoji';
import { parseLottie } from '../engine/lottie-runtime';

const cache = new Map<string, Promise<string>>();

export function fetchNotoSticker(code: string): Promise<string> {
  let pending = cache.get(code);
  if (!pending) {
    pending = fetch(notoLottieUrl(code))
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const text = await response.text();
        if (!parseLottie(text)) {
          throw new Error(t('Not a Lottie animation'));
        }
        return text;
      })
      .catch((error: unknown) => {
        cache.delete(code);
        throw error;
      });
    cache.set(code, pending);
  }
  return pending;
}
