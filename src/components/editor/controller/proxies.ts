import type { Dispatch, RefObject, SetStateAction } from 'react';
import { mediaStore } from '../../../core/storage/media-store';
import { createProxy, needsProxy, probeVideo } from '../../../core/media/proxy';
import type { EditorClip } from '../../../features/editor/types';

export interface CreateProxyActionsDeps {
  clipsRef: RefObject<EditorClip[]>;
  proxiesRef: RefObject<Map<string, string>>;
  proxyQueueRef: RefObject<Promise<void>>;
  proxyStartedRef: RefObject<Set<string>>;
  releaseClipNodes: (targetClips: EditorClip[]) => void;
  setProxyStatus: Dispatch<SetStateAction<Record<string, number | 'ready' | 'none' | 'failed'>>>;
  setUseProxies: Dispatch<SetStateAction<boolean>>;
  useProxiesRef: RefObject<boolean>;
}

export function createProxyActions(deps: CreateProxyActionsDeps) {
  const {
    clipsRef,
    proxiesRef,
    proxyQueueRef,
    proxyStartedRef,
    releaseClipNodes,
    setProxyStatus,
    setUseProxies,
    useProxiesRef,
  } = deps;

  function proxyKey(clip: EditorClip) {
    return clip.assetId ?? clip.url ?? clip.id;
  }

  /** Swaps the preview element of the clips that use `key`, keeping the playhead. */
  function refreshProxyNodes(key?: string) {
    // The next render's sync effect recreates the elements and seeks them to the playhead.
    releaseClipNodes(clipsRef.current.filter((clip) => clip.kind === 'video' && (!key || proxyKey(clip) === key)));
  }

  /** Makes (or loads the saved) preview proxy of a heavy video; runs one at a time. */
  function ensureProxy(clip: EditorClip) {
    const key = proxyKey(clip);
    const blob = clip.blob;
    if (clip.kind !== 'video' || !blob || proxyStartedRef.current.has(key)) {
      return;
    }
    proxyStartedRef.current.add(key);
    setProxyStatus((current) => ({ ...current, [key]: 0 }));
    proxyQueueRef.current = proxyQueueRef.current.then(async () => {
      try {
        const info = await probeVideo(blob);
        if (!info || !needsProxy(info)) {
          setProxyStatus((current) => ({ ...current, [key]: 'none' }));
          return;
        }
        let proxy: Blob | null = null;
        if (clip.assetId) {
          const saved = (await mediaStore.listAssets().catch(() => [])).find(
            (asset) => asset.status === 'ready' && asset.extra?.proxyOf === clip.assetId,
          );
          proxy = saved ? await mediaStore.getFile(saved.id) : null;
        }
        if (!proxy) {
          proxy = await createProxy(blob, info, {
            onProgress: (progress) => setProxyStatus((current) => ({ ...current, [key]: Math.min(0.99, progress) })),
          });
          if (proxy && clip.assetId) {
            await mediaStore
              .putBlob(proxy, { name: `proxy-${clip.name}`, extra: { proxyOf: clip.assetId } })
              .catch(() => undefined);
          }
        }
        if (!proxy) {
          setProxyStatus((current) => ({ ...current, [key]: 'failed' }));
          return;
        }
        proxiesRef.current.set(key, URL.createObjectURL(proxy));
        setProxyStatus((current) => ({ ...current, [key]: 'ready' }));
        if (useProxiesRef.current) {
          refreshProxyNodes(key);
        }
      } catch {
        setProxyStatus((current) => ({ ...current, [key]: 'failed' }));
      }
    });
  }

  function setProxiesEnabled(next: boolean) {
    if (next === useProxiesRef.current) {
      return;
    }
    setUseProxies(next);
    useProxiesRef.current = next;
    window.localStorage.setItem('studio-recorder-proxies', String(next));
    refreshProxyNodes();
  }

  return { proxyKey, refreshProxyNodes, ensureProxy, setProxiesEnabled };
}
