export interface PlatformCapabilities {
  /** Origin Private File System is available. */
  opfs: boolean;
  /** Workers can open synchronous OPFS handles (crash-safe streaming writes). */
  opfsSyncHandles: boolean;
  webCodecs: boolean;
  fileSystemAccess: boolean;
  /** Chromium engine: the browser family with full feature support. */
  chromium: boolean;
}

let cached: PlatformCapabilities | null = null;

export function getCapabilities(): PlatformCapabilities {
  if (cached) {
    return cached;
  }

  const hasWindow = typeof window !== 'undefined';
  const opfs = typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function';
  // `createSyncAccessHandle` is only exposed inside dedicated workers, so it can not be
  // feature-detected here. Every engine with OPFS + workers ships it (Chrome 102, Firefox 111,
  // Safari 15.2); the media store falls back to IndexedDB if opening a handle fails.
  const opfsSyncHandles = opfs && typeof Worker !== 'undefined';
  const brands = (navigator as Navigator & { userAgentData?: { brands?: Array<{ brand: string }> } }).userAgentData
    ?.brands;

  cached = {
    opfs,
    opfsSyncHandles,
    webCodecs: hasWindow && 'VideoEncoder' in window && 'VideoDecoder' in window,
    fileSystemAccess: hasWindow && 'showSaveFilePicker' in window,
    chromium: Boolean(brands?.some((entry) => entry.brand === 'Chromium')),
  };

  return cached;
}

/** For tests. */
export function resetCapabilitiesCache() {
  cached = null;
}
