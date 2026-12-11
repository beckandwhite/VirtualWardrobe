/**
 * I18nProvider + LanguageSwitcher integration tests (#107).
 *
 * These live in the jest-expo `screens` project so RNTL can mount the provider
 * and render the real switcher. The store is mocked at the module boundary so the
 * provider's async getSetting/setSetting never touches expo-sqlite (same pattern as
 * tests/i18n/useI18n.test.tsx and the other screen tests).
 *
 * NOTE on "active locale is visually marked": LanguageSwitcher marks the active
 * locale by *omission* — it filters the active locale out and renders a chip only
 * for every *other* supported locale (no checkmark / selected style in the source).
 * We therefore assert the active locale is absent from the options, which is the
 * component's real "visual mark". This is called out in the PR body so the reviewer
 * can decide whether a checkmark/selected style is actually wanted (see issue #107).
 */
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { render, fireEvent, waitFor } from '@testing-library/react-native';

// ── module-level mocks ─────────────────────────────────────────────────────────

jest.mock('@/store', () => ({
  // #115: the repo returns a Result<T>; the provider branches on `.ok`.
  r: {
    getSetting: jest.fn(),
    setSetting: jest.fn(),
  },
}));

// ── imports after mocks ────────────────────────────────────────────────────────
import { r } from '@/store';
import { I18nProvider, useI18n } from '@/i18n/useI18n';
import LanguageSwitcher from '@/i18n/LanguageSwitcher';
import { LOCALE_LABELS, LOCALES } from '@/i18n/strings';

const mockR = r as jest.Mocked<typeof r>;

// A tiny consumer that reads the context and offers a way to switch, so we can
// observe both "what the provider exposes" and "a switch re-renders the tree".
function LocaleProbe() {
  const { locale, setLocale } = useI18n();
  return (
    <View>
      <Text testID="locale">{locale}</Text>
      <TouchableOpacity testID="switch-to-de" onPress={() => setLocale('de')}>
        <Text>switch</Text>
      </TouchableOpacity>
    </View>
  );
}

// ── tests ──────────────────────────────────────────────────────────────────────

describe('I18nProvider', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockR.getSetting as jest.Mock).mockResolvedValue({ ok: true, value: 'en' });
    (mockR.setSetting as jest.Mock).mockResolvedValue({ ok: true, value: undefined });
  });

  it('exposes the current (persisted) locale through context', async () => {
    // A persisted choice is loaded on mount and distributed to consumers.
    (mockR.getSetting as jest.Mock).mockResolvedValue({ ok: true, value: 'fr' });
    const { getByText } = await render(
      <I18nProvider>
        <LocaleProbe />
      </I18nProvider>,
    );
    await waitFor(() => expect(getByText('fr')).toBeTruthy());
  });

  it('setLocale persists the choice and re-renders the tree with the new locale', async () => {
    const { getByTestId } = await render(
      <I18nProvider>
        <LocaleProbe />
      </I18nProvider>,
    );
    // Starts on the persisted/default locale.
    await waitFor(() => expect(getByTestId('locale').props.children).toBe('en'));

    await fireEvent.press(getByTestId('switch-to-de'));

    // The switch re-renders every consumer with the new locale (no reload)…
    await waitFor(() => expect(getByTestId('locale').props.children).toBe('de'));
    // …and it is persisted back through the store.
    expect(mockR.setSetting).toHaveBeenCalledWith('language', 'de');
  });
});

describe('LanguageSwitcher', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockR.getSetting as jest.Mock).mockResolvedValue({ ok: true, value: 'en' });
    (mockR.setSetting as jest.Mock).mockResolvedValue({ ok: true, value: undefined });
  });

  it('renders one option per non-active supported locale', async () => {
    // Active locale is 'en', so the switcher offers the other eight.
    const expected = (LOCALES as string[]).filter((l) => l !== 'en');
    expect(expected).toHaveLength(8);

    const { getByText } = await render(
      <I18nProvider>
        <LanguageSwitcher />
      </I18nProvider>,
    );
    await waitFor(() => {
      for (const locale of expected) {
        expect(getByText(LOCALE_LABELS[locale as keyof typeof LOCALE_LABELS])).toBeTruthy();
      }
    });
  });

  it('omits the active locale from the options (the active locale is marked by absence)', async () => {
    // Switch the active locale to German; the switcher must NOT offer 'Deutsch'
    // itself, but must now offer 'English' as an alternative.
    (mockR.getSetting as jest.Mock).mockResolvedValue({ ok: true, value: 'de' });
    const { getByText, queryByText } = await render(
      <I18nProvider>
        <LanguageSwitcher />
      </I18nProvider>,
    );
    await waitFor(() => expect(getByText('English')).toBeTruthy());
    expect(queryByText('Deutsch')).toBeNull();
  });

  it('tapping a language option calls setLocale (persists) with that locale', async () => {
    const { getByLabelText, getByText } = await render(
      <I18nProvider>
        <LanguageSwitcher />
      </I18nProvider>,
    );
    // Wait for the provider's one-time async load to settle before interacting.
    await waitFor(() => expect(getByText('Deutsch')).toBeTruthy());

    // Each chip carries its native label as the accessibility label, so pressing
    // 'Deutsch' must invoke setLocale('de') — observable via the store persist.
    await fireEvent.press(getByLabelText('Deutsch'));
    expect(mockR.setSetting).toHaveBeenCalledWith('language', 'de');
  });
});
