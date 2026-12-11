/**
 * CatalogSection integration tests (#111).
 *
 * RNTL component test in the jest-expo (screens) environment: the section
 * renders React Native primitives (View/Text/TouchableOpacity/Image), so it
 * cannot run in the bare-node `logic` project. The issue fixes the file at
 * tests/screens/catalog.test.tsx for the same reason as #118/#117 (jest-expo
 * environment, per jest.config.mjs's `screens` project testMatch).
 *
 * Mock boundaries (the only real ones): the store repository (`r.listStoreItems`
 * / `r.insertItem`) and expo-router navigation. No real SQLite is used; the
 * section is tested directly, not through the wardrobe screen (which mocks
 * CatalogSection with a no-op).
 *
 * i18n is mocked to return the key verbatim (mirrors the wardrobe/studio tests)
 * so assertions target stable strings: the section's own text is the key.
 */
import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { StoreItem, ItemCategory } from '@/store';
import { AppError } from '@/store/result';
import { WARDROBE_HREF, studioHref } from '@/navigation/routes';

// - module-level mocks -

jest.mock('expo-router', () => ({
  router: {
    replace: jest.fn(),
    push: jest.fn(),
  },
}));

jest.mock('@/store', () => ({
  r: {
    listStoreItems: jest.fn(),
    insertItem: jest.fn(),
  },
}));

// The section reads translated labels through the i18n hook; return the key so
// the rendered text equals the key (the same convention the wardrobe test uses).
jest.mock('@/i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));

// - imports after mocks -
import { r } from '@/store';
import CatalogSection from '@/catalog/CatalogSection';

const mockR = r as unknown as {
  listStoreItems: jest.Mock;
  insertItem: jest.Mock;
};
const mockRouter = router as unknown as {
  replace: jest.Mock;
  push: jest.Mock;
};

// - helpers -
function makeStoreItem(
  id: number,
  name: string,
  category: ItemCategory = 'top',
  color: string = 'black',
  imagePaths: string[] = [`file:///catalog/${id}.jpg`],
): StoreItem {
  return {
    id,
    source: 'catalog',
    name,
    category,
    color,
    imagePaths,
    specs: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

// A promise whose resolution the test controls, so a CTA copy-then-navigate can
// be held "in-flight" to exercise the double-tap latch.
function createDeferred<T = unknown>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

// - tests -
describe('CatalogSection', () => {
  beforeEach(() => {
    // Reset implementations too (a held-pending `mockReturnValue` from the latch
    // test would otherwise leak into the next test); then set shared defaults.
    jest.resetAllMocks();
    mockR.listStoreItems.mockResolvedValue({ ok: true, value: [] });
    mockR.insertItem.mockResolvedValue({ ok: true, value: { id: 1 } });
    // The latch test fires two presses in one act (RNTL logs an "overlapping
    // act" notice) and the error test drives the component's console.error-on-
    // failure path; silence console.error so the suite output stays clean.
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows a loading placeholder while the catalog is fetching', async () => {
    // Keep the fetch pending so the section stays in its loading state.
    const deferred = createDeferred();
    mockR.listStoreItems.mockReturnValue(deferred.promise);

    const { getByText, queryByText } = await render(<CatalogSection />);

    // While loading, the placeholder (not the empty-state text) is shown.
    expect(getByText('common.loading')).toBeTruthy();
    expect(queryByText('catalog.empty')).toBeNull();

    // Resolve the fetch; the section swaps the placeholder for the grid.
    deferred.resolve({ ok: true, value: [makeStoreItem(1, 'Blue Jeans')] });
    await waitFor(() => {
      expect(queryByText('common.loading')).toBeNull();
      expect(getByText('Blue Jeans')).toBeTruthy();
    });
  });

  it('shows the empty-section UI when the catalog returns no items', async () => {
    mockR.listStoreItems.mockResolvedValue({ ok: true, value: [] });

    const { getByText, queryByText } = await render(<CatalogSection />);

    await waitFor(() => {
      expect(queryByText('common.loading')).toBeNull();
      expect(getByText('catalog.empty')).toBeTruthy();
    });
  });

  it('adds a catalog item to the wardrobe and shows success feedback', async () => {
    const item = makeStoreItem(
      1,
      'Blue Jeans',
      'top',
      'black',
      ['file:///catalog/blue-jeans.jpg'],
    );
    mockR.listStoreItems.mockResolvedValue({ ok: true, value: [item] });
    // The copied id must match the store item id for the "added" state to show.
    mockR.insertItem.mockResolvedValue({ ok: true, value: { id: 1 } });

    const { getByText } = await render(<CatalogSection />);
    await waitFor(() => expect(getByText('catalog.add')).toBeTruthy());

    await fireEvent.press(getByText('catalog.add'));

    // Success feedback: the CTA flips to "added" (and disables), and the copy
    // lands via the expected store action with the catalog-derived fields.
    await waitFor(() => expect(getByText('catalog.added')).toBeTruthy());
    expect(mockR.insertItem).toHaveBeenCalledTimes(1);
    expect(mockR.insertItem).toHaveBeenCalledWith({
      type: 'top',
      name: 'Blue Jeans',
      color: 'black',
      tags: ['catalog'],
      imagePath: 'file:///catalog/blue-jeans.jpg',
    });
    expect(mockRouter.replace).toHaveBeenCalledWith(WARDROBE_HREF);
  });

  it('navigates to the studio with the item pre-selected on try-on', async () => {
    const item = makeStoreItem(7, 'Red Dress', 'dress', 'red');
    mockR.listStoreItems.mockResolvedValue({ ok: true, value: [item] });
    mockR.insertItem.mockResolvedValue({ ok: true, value: { id: 7 } });

    const { getByText } = await render(<CatalogSection />);
    await waitFor(() => expect(getByText('common.tryOn')).toBeTruthy());

    await fireEvent.press(getByText('common.tryOn'));

    // Try-on copies to a user Item first, then deep-links the studio preselecting
    // that id -- the same deep link a wardrobe item uses.
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith(studioHref(7)));
    expect(mockRouter.push).toHaveBeenCalledWith('/studio?id=7');
    expect(mockR.insertItem).toHaveBeenCalledTimes(1);
  });

  it('ignores a second tap while an action is in-flight (double-tap latch)', async () => {
    const item = makeStoreItem(1, 'Blue Jeans');
    mockR.listStoreItems.mockResolvedValue({ ok: true, value: [item] });
    // Hold the copy in-flight so a second tap lands before it resolves.
    const deferred = createDeferred();
    mockR.insertItem.mockReturnValue(deferred.promise);

    const { getByText, unmount } = await render(<CatalogSection />);
    await waitFor(() => expect(getByText('catalog.add')).toBeTruthy());

    // Both taps and the release live inside one act boundary: the handler runs
    // synchronously (setting the latch and calling insertItem) before its await,
    // so the second tap is dropped while the first copy is still pending. We do
    // not await the presses individually because the first copy is held pending.
    await act(async () => {
      fireEvent.press(getByText('catalog.add'));
      fireEvent.press(getByText('catalog.add'));
      // The latch dropped the second call -- exactly one insert is in flight, and
      // no navigation has fired yet.
      expect(mockR.insertItem).toHaveBeenCalledTimes(1);
      expect(mockRouter.replace).not.toHaveBeenCalled();
      // Release the held copy; its `finally` runs on the next microtask.
      deferred.resolve({ ok: true, value: { id: 1 } });
      await deferred.promise;
    });

    expect(mockRouter.replace).toHaveBeenCalledWith(WARDROBE_HREF);
    expect(mockR.insertItem).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('releases the in-flight latch between sequential actions', async () => {
    // The same `finally` that releases the latch on the happy path is what also
    // releases it after a failure, so a completed action unblocks the next one.
    const item = makeStoreItem(1, 'Blue Jeans');
    mockR.listStoreItems.mockResolvedValue({ ok: true, value: [item] });
    mockR.insertItem.mockResolvedValue({ ok: true, value: { id: 1 } });

    const { getByText } = await render(<CatalogSection />);
    await waitFor(() => expect(getByText('catalog.add')).toBeTruthy());

    // First action completes and releases the latch in its finally.
    await fireEvent.press(getByText('catalog.add'));
    await waitFor(() => expect(mockR.insertItem).toHaveBeenCalledTimes(1));

    // A subsequent tap is accepted -- the latch no longer blocks it.
    await fireEvent.press(getByText('common.tryOn'));
    await waitFor(() => expect(mockR.insertItem).toHaveBeenCalledTimes(2));
  });

  it('shows an error notice and skips navigation when an action fails', async () => {
    const item = makeStoreItem(1, 'Blue Jeans');
    mockR.listStoreItems.mockResolvedValue({ ok: true, value: [item] });
    const error = new AppError('INSERT_ITEM', 'Disk full');
    mockR.insertItem.mockResolvedValue({ ok: false, error });

    const { getByText } = await render(<CatalogSection />);
    await waitFor(() => expect(getByText('catalog.add')).toBeTruthy());

    await fireEvent.press(getByText('catalog.add'));

    // The typed failure is surfaced as a notice; no copy succeeded, so neither
    // CTA navigates. (The latch is released in the same `finally` that runs on
    // every path, exercised by the "releases the in-flight latch" test above.)
    await waitFor(() => expect(getByText('Disk full')).toBeTruthy());
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });
});
