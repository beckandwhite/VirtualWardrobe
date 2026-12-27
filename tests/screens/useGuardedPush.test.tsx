/**
 * useGuardedPush hook-wiring tests (#226).
 *
 * The pure decision (`shouldNavigate` / `shouldPush`) is covered in
 * tests/navigation/. These tests exercise only the router-bound wrapper: the
 * mount-flag lifecycle (#48), the stable NavState ref that carries the dedup
 * record across calls (#47), and the `router.push` call itself.
 *
 * Lives under tests/screens/ so the jest-expo `screens` project (which provides
 * RNTL's `renderHook`) picks it up. `expo-router` is mocked at the module
 * boundary; Date.now is stubbed so the debounce window is deterministic.
 */
import { renderHook } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
}));

import { router } from 'expo-router';
import { useGuardedPush } from '@/navigation/useGuardedPush';
import { DOUBLE_PUSH_WINDOW_MS } from '@/navigation/pushGuard';

const mockPush = router.push as jest.Mock;

let now = 1_000_000;

beforeEach(() => {
  mockPush.mockClear();
  now = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('useGuardedPush', () => {
  it('pushes the href via the router while mounted', async () => {
    const { result } = await renderHook(() => useGuardedPush());

    result.current('/item/abc');

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/item/abc');
  });

  it('passes an object href through unchanged', async () => {
    const { result } = await renderHook(() => useGuardedPush());
    const href = { pathname: '/item/[id]', params: { id: 'abc' } } as const;

    result.current(href);

    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(href);
  });

  it('drops a navigation issued after the screen unmounted', async () => {
    const { result, unmount } = await renderHook(() => useGuardedPush());
    const push = result.current;

    await unmount();
    push('/item/abc');

    expect(mockPush).not.toHaveBeenCalled();
  });

  it('dedupes the same target within the debounce window', async () => {
    const { result } = await renderHook(() => useGuardedPush());

    result.current('/capture');
    now += DOUBLE_PUSH_WINDOW_MS - 1;
    result.current('/capture');

    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('allows the same target again once the window has elapsed', async () => {
    const { result } = await renderHook(() => useGuardedPush());

    result.current('/capture');
    now += DOUBLE_PUSH_WINDOW_MS;
    result.current('/capture');

    expect(mockPush).toHaveBeenCalledTimes(2);
  });

  it('pushes different targets in quick succession', async () => {
    const { result } = await renderHook(() => useGuardedPush());

    result.current('/capture');
    result.current('/looks');

    expect(mockPush).toHaveBeenCalledTimes(2);
    expect(mockPush).toHaveBeenNthCalledWith(1, '/capture');
    expect(mockPush).toHaveBeenNthCalledWith(2, '/looks');
  });

  it('keeps a stable callback and dedup state across re-renders', async () => {
    const { result, rerender } = await renderHook(() => useGuardedPush());
    const first = result.current;

    first('/capture');
    await rerender({});
    expect(result.current).toBe(first);
    result.current('/capture');

    expect(mockPush).toHaveBeenCalledTimes(1);
  });
});
