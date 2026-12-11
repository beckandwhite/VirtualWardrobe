// systemLocalePrefix() lives in useI18n.tsx, whose top-level `import { r } from
// '@/store'` would otherwise drag the whole store + expo-sqlite (ESM) chain into
// the node project. We mock the store boundary — the real boundary, and the one
// the provider actually touches — so only the pure mapping is exercised. This
// mirrors the pattern in tests/i18n/useI18n.test.tsx.
jest.mock('@/store', () => ({ r: {} }));

import { systemLocalePrefix } from '@/i18n/useI18n';
import { LOCALE_LABELS } from '@/i18n/strings';

// systemLocalePrefix() is the fallback the I18nProvider uses when the user has
// no persisted language choice: it reads the device's BCP-47 locale tag from RN's
// global `Settings` and collapses it to a *known* prefix key. This is pure
// (no React, no store), so it lives in the node `logic` project next to
// strings.test.ts and exercises the real mapping without mounting the provider.
//
// The function reads RN's global `Settings.locale` (NOT expo-localization — the
// React layer is deliberately expo-free, M3-3 AC2), so we drive it by setting
// `globalThis.settings` and clearing it between tests to avoid leakage.
const g = globalThis as { settings?: { locale?: string } };

function withSystemLocale(locale: string | undefined): void {
  g.settings = locale === undefined ? undefined : { locale };
}

afterEach(() => {
  // Restore the clean global so one test's locale can't bleed into the next.
  delete g.settings;
});

describe('systemLocalePrefix', () => {
  it('returns undefined when the system locale global is absent (degrade to default)', () => {
    // No globalThis.settings at all -> the provider falls back to DEFAULT_LOCALE.
    expect(systemLocalePrefix()).toBeUndefined();
  });

  it('returns undefined when settings.locale is blank', () => {
    withSystemLocale('');
    expect(systemLocalePrefix()).toBeUndefined();
  });

  it('collapses a region subtag to its base prefix (en-US -> en)', () => {
    withSystemLocale('en-US');
    expect(systemLocalePrefix()).toBe('en');
  });

  it('collapses a region subtag to its base prefix (de-AT -> de)', () => {
    withSystemLocale('de-AT');
    expect(systemLocalePrefix()).toBe('de');
  });

  it('matches a full region variant when that exact tag is a known locale (zh-CN)', () => {
    // zh-CN is itself a supported locale key, so the exact tag wins over the base.
    withSystemLocale('zh-CN');
    expect(systemLocalePrefix()).toBe('zh-CN');
  });

  it('accepts a bare base locale with no region (fr -> fr)', () => {
    withSystemLocale('fr');
    expect(systemLocalePrefix()).toBe('fr');
  });

  it('normalizes underscore separators to hyphens (de_DE -> de)', () => {
    withSystemLocale('de_DE');
    expect(systemLocalePrefix()).toBe('de');
  });

  it('lower-cases the extracted prefix (EN-GB -> en)', () => {
    withSystemLocale('EN-GB');
    expect(systemLocalePrefix()).toBe('en');
  });

  it('returns undefined for an unknown locale so the provider can fall back', () => {
    // 'ja' is not a supported locale -> undefined -> provider uses DEFAULT_LOCALE.
    withSystemLocale('ja-JP');
    expect(systemLocalePrefix()).toBeUndefined();
  });

  it('maps every supported base prefix to itself (round-trip sanity)', () => {
    for (const locale of Object.keys(LOCALE_LABELS)) {
      // Only bare prefixes round-trip unchanged; region variants collapse.
      if (locale.includes('-')) continue;
      withSystemLocale(locale.toUpperCase());
      expect(systemLocalePrefix()).toBe(locale);
    }
  });
});
