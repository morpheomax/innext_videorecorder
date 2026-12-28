/**
 * The AI settings the user chose in the AI panel (provider, model, key), shared with the voices
 * that run on the user's own AI account (Gemini and OpenAI text-to-speech). The key is kept in
 * memory for this tab; it is saved on the device only when the user ticks "remember".
 */
// Only types from llm.ts: this module is read by the voices, which must not load the agent tools.
import type { LlmProvider } from './llm';

const PROVIDERS: LlmProvider[] = ['claude', 'gemini', 'openai'];
const DEFAULT_MODEL = 'claude-opus-5-5';

const SETTINGS_KEY = 'studio-recorder:ai-settings';
const CHANGE_EVENT = 'studio-recorder:ai-settings';

export interface StoredSettings {
  provider: LlmProvider;
  model: string;
  remember: boolean;
  apiKey?: string;
}

let sessionKey: { provider: LlmProvider; apiKey: string } | null = null;

export function loadSettings(): StoredSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as StoredSettings | null;
    if (stored?.provider && PROVIDERS.includes(stored.provider)) {
      return stored;
    }
  } catch {
    // Ignore a broken entry.
  }
  return { provider: 'claude', model: DEFAULT_MODEL, remember: false };
}

/** Saves the settings (the key only when remembered) and tells the voice panels. */
export function saveSettings(settings: StoredSettings, apiKey: string) {
  const value: StoredSettings = { ...settings, ...(settings.remember && apiKey ? { apiKey } : {}) };
  if (!settings.remember) {
    delete value.apiKey;
  }
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(value));
  sessionKey = apiKey.trim() ? { provider: settings.provider, apiKey: apiKey.trim() } : null;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** The key for a provider, if the user gave one in the AI panel (this tab or remembered). */
export function aiKeyFor(provider: LlmProvider) {
  if (sessionKey?.provider === provider) {
    return sessionKey.apiKey;
  }
  if (typeof localStorage === 'undefined') {
    return null;
  }
  const stored = loadSettings();
  return stored.provider === provider && stored.remember && stored.apiKey?.trim() ? stored.apiKey.trim() : null;
}

/** Calls `listener` when the AI settings change; returns the unsubscribe function. */
export function onSettingsChange(listener: () => void) {
  window.addEventListener(CHANGE_EVENT, listener);
  return () => window.removeEventListener(CHANGE_EVENT, listener);
}
