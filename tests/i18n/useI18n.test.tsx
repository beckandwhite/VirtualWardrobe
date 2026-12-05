/**
 * I18nProvider / useI18n React-layer tests (#118).
 *
 * #118's invariant: the locale is resolved EXACTLY ONCE — in I18nProvider's mount
 * effect — and distributed to every consumer through React context. useI18n must
 * NOT re-read the persisted setting (or the system locale) on each render. These
 * tests assert that the context value is memoised: the `t` (and `setLocale`)
 * references returned by useI18n stay referentially stable across re-renders while
 * the locale is unchanged, and the persisted value is loaded a single time.
 *
 * Dependency rationale: like the other React tests, this runs under the jest-expo
 * (screens) project so RNTL's `renderHook` can mount the provider. The store is
 * mocked at the module boundary so the provider's one-time async load never
 * touches expo-sqlite.
 */
import React from 'react';
import { renderHook, act } from '@testing-library/react-native';

// ── module-level mocks ────────────────────────────────────────────────────────

jest.mock('@/store', () => ({
  r: {
    // #115: the repo returns a Result<T>; the provider branches on `.ok`.
    getSetting: jest.fn().mockResolvedValue({ ok: true, value: undefined }),
    setSetting: jest.fn().mockResolvedValue({ ok: true, value: undefined }),
  },
}));

// ── imports after mocks ───────────────────────────────────────────────────────
import { r } from '@/store';
import { I18nProvider, useI18n } from '@/i18n/useI18n';

const mockR = r as jest.Mocked<typeof r>;

// ── helpers ───────────────────────────────────────────────────────────────────

function renderI18n() {
  return renderHook(() => useI18n(), {
    wrapper: ({ children }) => <I18nProvider>{children}</I18nProvider>,
  });
}

// Let the provider's one-time mount effect settle (the async getSetting load)
// inside act, so any state update it schedules is flushed before we assert.
async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('I18nProvider / useI18n (#118 locale-computed-once invariant)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockR.getSetting as jest.Mock).mockResolvedValue({ ok: true, value: undefined });
    (mockR.setSetting as jest.Mock).mockResolvedValue({ ok: true, value: undefined });
  });

  it('returns a stable `t` reference across re-renders (memoised)', async () => {
    const { result, rerender } = await renderI18n();
    await flush();

    const t1 = result.current.t;
    expect(typeof t1).toBe('function');

    // Re-render the provider several times without changing the locale.
    await rerender(undefined);
    const t2 = result.current.t;
    await rerender(undefined);
    const t3 = result.current.t;

    // The memoised translator must be the SAME reference every time the locale is
    // unchanged — the consumer never rebuilds `t` per render.
    expect(t2).toBe(t1);
    expect(t3).toBe(t1);
  });

  it('returns a stable `setLocale` reference across re-renders (memoised)', async () => {
    const { result, rerender } = await renderI18n();
    await flush();

    const set1 = result.current.setLocale;
    await rerender(undefined);
    expect(result.current.setLocale).toBe(set1);
  });

  it('reads the persisted locale exactly once on mount, not per render', async () => {
    const { rerender } = await renderI18n();
    await flush();

    // The single mount effect is the only place the persisted setting is read.
    expect(mockR.getSetting).toHaveBeenCalledTimes(1);
    expect(mockR.getSetting).toHaveBeenCalledWith('language');

    // Re-rendering consumers must not trigger another persisted-locale read.
    await rerender(undefined);
    await rerender(undefined);
    await flush();
    expect(mockR.getSetting).toHaveBeenCalledTimes(1);
  });

  it('falls back to the default locale when nothing is persisted', async () => {
    const { result } = await renderI18n();
    await flush();
    expect(result.current.locale).toBe('en');
  });

  it('rebuilds `t` only when the locale actually changes', async () => {
    const { result } = await renderI18n();
    await flush();
    const t1 = result.current.t;

    // A locale switch (setLocale) is the one event allowed to change `t`.
    await act(async () => {
      await result.current.setLocale('fr');
    });

    expect(result.current.locale).toBe('fr');
    expect(result.current.t).not.toBe(t1); // memoised on [locale]: rebuilt when it changes
    expect(mockR.setSetting).toHaveBeenCalledWith('language', 'fr');
  });
});
