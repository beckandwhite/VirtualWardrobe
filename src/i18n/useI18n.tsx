import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { r } from '@/store';
import {
  translate,
  resolveLocale,
  LOCALE_LABELS,
  DEFAULT_LOCALE,
  type Locale,
} from './strings';
import { log } from '@/log';

// M3-3 i18n React layer. Thin wrapper over the pure core (`strings.ts`) — the
// only thing that touches the store. Language is a persisted setting, so a
// switch writes app_settings then re-renders; it never reloads the app (no
// `expo-localization`, no reload-crash, M3-3 AC2).
//
// #118 invariant — locale is resolved EXACTLY ONCE, in `I18nProvider`'s mount
// effect (the single `r.getSetting('language')` read + system-locale fallback),
// then distributed to every consumer through React context. `useI18n` only calls
// `useContext`: it never re-reads the persisted setting or the system locale on
// each render, so there is no per-render async work and no flicker. `t` is
// memoised on `[locale]` and `setLocale` on `[]`, so both stay referentially
// stable across re-renders until the locale actually changes. This invariant is
// guarded by tests/i18n/useI18n.test.tsx.

export interface I18n {
  locale: Locale;
  t: (key: string, params?: Record<string, string | number>) => string;
  setLocale: (locale: Locale) => void;
}

const I18nContext = createContext<I18n>({
  locale: DEFAULT_LOCALE,
  t: (key, params) => translate(DEFAULT_LOCALE, key, params),
  setLocale: () => undefined,
});

export function useI18n(): I18n {
  return useContext(I18nContext);
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocal] = useState<Locale>(DEFAULT_LOCALE);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        // Persisted choice wins; fall back to the system language's BCP-47
        // prefix (e.g. "es-MX" -> "es") when the user has no saved choice.
        // #115: getSetting now returns a Result — a failed read degrades to the
        // system-locale fallback rather than crashing the provider.
        const res = await r.getSetting('language');
        if (!res.ok) {
          log.error('useI18n', 'load failed', res.error);
        } else {
          const saved = res.value || undefined;
          const next = resolveLocale(saved ?? systemLocalePrefix());
          if (alive) setLocal(next);
        }
      } catch (e) {
        log.error('useI18n', 'load failed', e);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // #118: memoised on `[locale]` — referentially stable across re-renders while
  // the locale is unchanged, so consumers never rebuild `t` per render.
  const t = useCallback(
    (key: string, params?: Record<string, string | number>) => translate(locale, key, params),
    [locale],
  );

  const setLocale = useCallback(
    async (next: Locale) => {
      setLocal(next); // re-render immediately; no reload
      try {
        // #115: setSetting returns a Result; a failed persist is logged but the
        // in-memory switch already happened, so the UI stays consistent.
        const res = await r.setSetting('language', next);
        if (!res.ok) log.error('useI18n', 'persist failed', res.error);
      } catch (e) {
        log.error('useI18n', 'persist failed', e);
      }
    },
    [],
  );

  // Minimal so consumers can render a switcher without importing the core.
  const value: I18n = { locale, t, setLocale };
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

// System-language BCP-47 prefix -> known locale, or undefined (use default).
// Exported (not private) so the pure mapping can be unit-tested directly in the
// node `logic` project (tests/i18n/useI18n.test.ts) without mounting React.
export function systemLocalePrefix(): string | undefined {
  // `settings` is RN's global; guarded so the pure core stays expo-free and the
  // hook degrades to the default locale when the global is absent (tests/web).
  const raw = (globalThis as { settings?: { locale?: string } }).settings?.locale;
  if (!raw) return undefined;

  const normalized = raw.replace(/_/g, '-');
  if (normalized in LOCALE_LABELS) return normalized as Locale;

  const prefix = normalized.split('-')[0].toLowerCase();
  if (prefix in LOCALE_LABELS) return prefix as Locale;

  return undefined;
}
