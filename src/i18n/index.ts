/**
 * Interface language. Spanish is the source language: every UI string is written in Spanish and
 * wrapped in t(), and en.ts maps it to English. A missing entry falls back to the Spanish text.
 *
 * One page has one language: /studio/ is Spanish and /en/studio/ is English. The browser reads it
 * from <html lang>, so module-level tables can call t() too. Astro pages use translator(locale).
 */
import { en } from './en';

export type Locale = 'es' | 'en';
export const LOCALES: Locale[] = ['es', 'en'];
export const DEFAULT_LOCALE: Locale = 'es';

const DICTIONARIES: Record<Locale, Record<string, string> | null> = { es: null, en };

function detectLocale(): Locale {
  if (typeof document === 'undefined') {
    return DEFAULT_LOCALE;
  }
  return document.documentElement.lang.toLowerCase().startsWith('en') ? 'en' : DEFAULT_LOCALE;
}

let current: Locale = detectLocale();

export function getLocale(): Locale {
  return current;
}

/** For tests and server rendering; the browser takes the language from the page. */
export function setLocale(locale: Locale) {
  current = locale;
}

export type TranslateVars = Record<string, string | number>;

function interpolate(text: string, vars?: TranslateVars) {
  return vars ? text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match)) : text;
}

/** Translates a Spanish UI string. `{name}` placeholders take their values from vars. */
export function translate(locale: Locale, text: string, vars?: TranslateVars): string {
  return interpolate(DICTIONARIES[locale]?.[text] ?? text, vars);
}

/** Marks a Spanish string for translation where it is defined; translate it where it is shown. */
export function msg(text: string) {
  return text;
}

export function t(text: string, vars?: TranslateVars): string {
  return translate(current, text, vars);
}

/** Bound t() for a fixed language, for Astro pages rendered at build time. */
export function translator(locale: Locale) {
  return (text: string, vars?: TranslateVars) => translate(locale, text, vars);
}

/** Site routes per language. */
export const ROUTES = {
  home: { es: '/', en: '/en/' },
  studio: { es: '/studio/', en: '/en/studio/' },
  help: { es: '/ayuda/', en: '/en/help/' },
  privacy: { es: '/privacidad/', en: '/en/privacy/' },
} as const;

export type RouteId = keyof typeof ROUTES;

export function routeFor(id: RouteId, locale: Locale = current) {
  return ROUTES[id][locale];
}
