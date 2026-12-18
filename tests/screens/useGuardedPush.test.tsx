import React from 'react';
import { renderHook } from '@testing-library/react-native';
import { router } from 'expo-router';
import { useGuardedPush } from '@/navigation/useGuardedPush';
import { DOUBLE_PUSH_WINDOW_MS } from '@/navigation/pushGuard';

// Mock expo-router
jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
  },
  type: {
    Href: string;
  },
}));

describe('useGuardedPush', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('pushes the href via the router on the happy path', () => {
    const { result } = renderHook(() => useGuardedPush());
    
    result.current('/home');
    
    expect(router.push).toHaveBeenCalledWith('/home');
  });

  it('does not push if the hook has unmounted', () => {
    const { result, unmount } = renderHook(() => useGuardedPush());
    
    unmount();
    
    result.current('/home');
    
    expect(router.push).not.toHaveBeenCalled();
  });

  it('suppresses a second push to the same target within the debounce window', () => {
    const { result } = renderHook(() => useGuardedPush());
    
    result.current('/home');
    expect(router.push).toHaveBeenCalledTimes(1);
    
    // Immediate second push to same target
    result.current('/home');
    expect(router.push).toHaveBeenCalledTimes(1);
    
    // Push after window
    jest.advanceTimersByTime(DOUBLE_PUSH_WINDOW_MS + 1);
    result.current('/home');
    expect(router.push).toHaveBeenCalledTimes(2);
  });

  it('allows different targets in quick succession', () => {
    const { result } = renderHook(() => useGuardedPush());
    
    result.current('/home');
    result.current('/settings');
    
    expect(router.push).toHaveBeenCalledWith('/home');
    expect(router.push).toHaveBeenCalledWith('/settings');
    expect(router.push).toHaveBeenCalledTimes(2);
  });
});
