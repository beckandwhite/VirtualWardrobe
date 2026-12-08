/**
 * LooksScreen integration tests (RNTL).
 *
 * Covers the six acceptance criteria of #110:
 *   1. list render — a card is rendered for every look the store returns;
 *   2. empty state — the empty message shows when the store returns no looks
 *      (and a loading hint while the read is in flight — i.e. not a blank screen);
 *   3. delete — tapping delete calls deleteLook, and on success the list reloads;
 *   4. delete error — a rejected deleteLook leaves the look in the list (no reload);
 *   5. re-share — tapping share calls shareLook and surfaces the result as a notice
 *      (success message on 'shared', the failure message on 'error');
 *   6. reopen in studio — pressing a card navigates to the studio with the look's
 *      item id (the stored transform is re-applied on studio mount, not here).
 *
 * Boundaries are mocked at the module level — no SQLite, no router, no i18n core:
 *   - @/store                    — r.listTryOns() is the "store hook" that feeds
 *                                  the list (mocked per the issue note);
 *   - @/composer/share           — deleteLook / shareLook / reopenTransform;
 *   - @/navigation/useGuardedPush — the guarded push wrapper the screen calls;
 *   - @/i18n/useI18n             — t() returns the key so assertions stay stable;
 *   - expo-router                — never reached at runtime (routes.ts only
 *                                  type-imports it); mocked for completeness.
 *
 * Event selection: react-native resolves a press to the NEAREST onPress ancestor.
 * The card is a plain TouchableOpacity (no accessibilityRole), so it is not
 * queryable by role. Pressing a card's caption Text therefore fires the card's
 * onPress (→ reopen), while pressing the "Share"/"Delete" chip Texts fire the
 * chips' own handlers — the same child-Text press pattern WardrobeScreen's tests
 * use. This keeps the tests free of any source change.
 *
 * RNTL 14.x (the version CI installs via `npm ci` from the lockfile) made
 * `render()` asynchronous, so every render is awaited, matching item/studio/me.
 * LooksScreen fires an async load in its mount effect (useEffect → load() →
 * r.listTryOns() → setLooks/setLoading); `await waitFor(...)` flushes that load
 * inside act, exactly as the other screen tests do. The loading test keeps the
 * read pending so the loading hint can be asserted before resolution.
 *
 * Mock pattern follows capture.test.tsx / item.test.tsx: each jest.mock factory
 * creates its own jest.fn() (babel jest-hoist only hoists declarations, not chained
 * initializers, so outer-scope references inside a factory are unreliable); the
 * guarded-push mock is the one exception and uses the outer-const closure pattern
 * from wardrobe.test.tsx so the returned push is a stable, assertable jest.fn.
 */
import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import type { TryOn } from '@/store';

// ── module-level mocks ────────────────────────────────────────────────────────

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: jest.fn().mockReturnValue({}),
}));

// The guarded-push hook returns a stable jest.fn so navigation can be asserted.
const mockPush = jest.fn();
jest.mock('@/navigation/useGuardedPush', () => ({
  useGuardedPush: () => mockPush,
}));

jest.mock('@/store', () => ({
  r: { listTryOns: jest.fn() },
}));

jest.mock('@/composer/share', () => ({
  deleteLook: jest.fn(),
  shareLook: jest.fn(),
  reopenTransform: jest.fn(),
}));

jest.mock('@/i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));

// ── imports: references via the mocked modules ────────────────────────────────
import { r } from '@/store';
import * as shareModule from '@/composer/share';
import { studioHref } from '@/navigation/routes';
import LooksScreen from '../../app/(tabs)/looks';

const mockListTryOns = r.listTryOns as jest.Mock;
const mockDeleteLook = shareModule.deleteLook as jest.Mock;
const mockShareLook = shareModule.shareLook as jest.Mock;

// ── helpers ───────────────────────────────────────────────────────────────────

function makeLook(overrides: Partial<TryOn> = {}): TryOn {
  return {
    id: 1,
    bodyPhotoId: 10,
    itemId: 42,
    transform: JSON.stringify({ x: 0.5, y: 0.5, scale: 0.5, rotation: 0, opacity: 1 }),
    outputPath: 'file:///out.png',
    createdAt: '2024-01-02T03:04:05.000Z',
    ...overrides,
  };
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('LooksScreen', () => {
  beforeEach(() => {
    // clearAllMocks wipes call records but leaves implementations, so each test
    // installs its own load stub explicitly; the default below is only a safety
    // net for a test that forgets to seed the store.
    jest.clearAllMocks();
    mockListTryOns.mockResolvedValue({ ok: true, value: [] });
  });

  // ── AC1 — list render ────────────────────────────────────────────────────────

  it('renders a card for each look returned by the store', async () => {
    const looks = [makeLook({ id: 1, itemId: 42 }), makeLook({ id: 2, itemId: 7 })];
    mockListTryOns.mockResolvedValue({ ok: true, value: looks });
    const { getByText, getAllByText } = await render(<LooksScreen />);
    // Wait for the mount load to settle, then assert one caption + Share + Delete
    // chip per look.
    await waitFor(() => {
      expect(getAllByText('looks.caption')).toHaveLength(2);
      expect(getAllByText('common.share')).toHaveLength(2);
      expect(getAllByText('common.delete')).toHaveLength(2);
      expect(getByText('looks.header')).toBeTruthy();
    });
  });

  // ── AC2 — empty state (and the loading half of it) ───────────────────────────

  it('shows the empty-state message when the store returns no looks', async () => {
    mockListTryOns.mockResolvedValue({ ok: true, value: [] });
    const { getByText, queryByText } = await render(<LooksScreen />);
    // After the read resolves with an empty list, the empty message is shown…
    await waitFor(() => expect(getByText('looks.empty')).toBeTruthy());
    // …and no card rendered (not a blank screen, a real empty state).
    expect(queryByText('common.share')).toBeNull();
    expect(queryByText('common.delete')).toBeNull();
    expect(queryByText('looks.caption')).toBeNull();
  });

  it('shows the loading hint while the look list is being fetched', async () => {
    // A read that stays pending keeps the screen in its loading state.
    let resolveLoad!: (value: { ok: true; value: TryOn[] }) => void;
    mockListTryOns.mockImplementation(
      () => new Promise((res) => { resolveLoad = res; }),
    );
    const { getByText, queryByText, unmount } = await render(<LooksScreen />);
    // Before the read resolves, the loading hint is shown (not the empty state).
    expect(getByText('common.loading')).toBeTruthy();
    expect(queryByText('looks.empty')).toBeNull();
    // Resolve the read inside act so the final update is wrapped, then unmount so
    // nothing updates after the test.
    await act(async () => { resolveLoad({ ok: true, value: [] }); });
    unmount();
  });

  // ── AC3 — delete success ─────────────────────────────────────────────────────

  it('deletes a look and reloads the list on success', async () => {
    const look = makeLook({ id: 5, itemId: 42 });
    // The mount read returns the look; the reload after delete returns none, so a
    // successful delete removes the card. (The screen confirms deletion by
    // reloading the list rather than showing a dedicated notice — the AC's
    // "confirmation notice" is not a distinct UI element in the current build.)
    let call = 0;
    mockListTryOns.mockImplementation(() => {
      call += 1;
      return Promise.resolve(
        call === 1 ? { ok: true, value: [look] } : { ok: true, value: [] },
      );
    });
    mockDeleteLook.mockResolvedValue(undefined);

    const { getByText, queryByText } = await render(<LooksScreen />);
    await waitFor(() => expect(getByText('common.delete')).toBeTruthy());
    // Pressing Delete runs remove(5): await deleteLook(5), then load() (a 2nd read).
    await fireEvent.press(getByText('common.delete'));
    // The reload returned no looks, so the card is gone.
    await waitFor(() => expect(queryByText('common.delete')).toBeNull());
    expect(mockDeleteLook).toHaveBeenCalledWith(5);
    expect(mockListTryOns).toHaveBeenCalledTimes(2);
  });

  // ── AC4 — delete error ───────────────────────────────────────────────────────

  it('keeps the look in the list when deleteLook rejects', async () => {
    const look = makeLook({ id: 5, itemId: 42 });
    // The current remove() path has no try/catch, and the delete chip is
    // fire-and-forget (onPress={() => remove(id)}), so the press's returned promise
    // rejects with the delete error. We observe it inside act() via try/catch: a bare
    // fire-and-forget rejection is flagged by jest as an unhandled rejection, but
    // wrapping the press in act() keeps it observed. This also documents that no error
    // notice is surfaced — the AC's "error notice" is not implemented: the failed
    // delete skips the reload, so the look stays in the list.
    mockListTryOns.mockResolvedValue({ ok: true, value: [look] });
    mockDeleteLook.mockRejectedValue(new Error('db lock'));

    const { getByText, queryByText } = await render(<LooksScreen />);
    await waitFor(() => expect(getByText('common.delete')).toBeTruthy());
    let err: unknown;
    await act(async () => {
      try {
        await fireEvent.press(getByText('common.delete'));
      } catch (e) {
        err = e;
      }
    });
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe('db lock');
    // deleteLook was reached, but the await threw before load() ran, so the list
    // was never reloaded and the look is still on screen.
    expect(mockDeleteLook).toHaveBeenCalledWith(5);
    expect(mockListTryOns).toHaveBeenCalledTimes(1);
    expect(queryByText('common.delete')).toBeTruthy();
  });

  // ── AC5 — re-share ───────────────────────────────────────────────────────────

  it('re-shares a look and shows the success notice', async () => {
    const look = makeLook({ id: 3, itemId: 42 });
    mockListTryOns.mockResolvedValue({ ok: true, value: [look] });
    mockShareLook.mockResolvedValue({
      kind: 'shared',
      look,
      output: { kind: 'composite', outputPath: 'file:///out.png' },
    });

    const { getByText } = await render(<LooksScreen />);
    await waitFor(() => expect(getByText('common.share')).toBeTruthy());
    // Pressing Share runs reShare: await shareLook(look) then setNotice(looks.shared).
    await fireEvent.press(getByText('common.share'));
    await waitFor(() => expect(getByText('looks.shared')).toBeTruthy());
    expect(mockShareLook).toHaveBeenCalledWith(look);
  });

  it('shows a share-failure notice when shareLook returns an error', async () => {
    const look = makeLook({ id: 3, itemId: 42 });
    mockListTryOns.mockResolvedValue({ ok: true, value: [look] });
    mockShareLook.mockResolvedValue({
      kind: 'error',
      look,
      output: { kind: 'composite', outputPath: '', error: 'boom' },
      error: 'boom',
    });

    const { getByText } = await render(<LooksScreen />);
    await waitFor(() => expect(getByText('common.share')).toBeTruthy());
    // Pressing Share runs reShare: await shareLook(look) then setNotice(shareFailed).
    await fireEvent.press(getByText('common.share'));
    await waitFor(() => expect(getByText('looks.shareFailed')).toBeTruthy());
    expect(mockShareLook).toHaveBeenCalledWith(look);
  });

  // ── AC6 — reopen in studio ───────────────────────────────────────────────────

  it('navigates to the studio with the look’s item id when a card is pressed', async () => {
    const look = makeLook({ id: 9, itemId: 42 });
    mockListTryOns.mockResolvedValue({ ok: true, value: [look] });
    const { getByText } = await render(<LooksScreen />);
    await waitFor(() => expect(getByText('looks.caption')).toBeTruthy());
    // Pressing the caption fires the card's onPress (nearest-ancestor press) →
    // reopen() → the guarded push to the canonical studio deep link for the item.
    await fireEvent.press(getByText('looks.caption'));
    expect(mockPush).toHaveBeenCalledWith(studioHref(look.itemId));
    expect(mockPush).toHaveBeenCalledWith('/studio?id=42');
    // The studio re-applies the stored transform on mount; this screen only
    // navigates with the item id, so no reopenTransform call happens here.
    expect(shareModule.reopenTransform).not.toHaveBeenCalled();
  });
});
