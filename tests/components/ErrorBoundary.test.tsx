/**
 * ErrorBoundary tests (#117).
 *
 * RNTL component test in the jest-expo (screens) environment: the boundary
 * renders React Native primitives (View/Text/Pressable), so it cannot run in the
 * bare-node `logic` project. AC4 requires this file to live under the
 * tests/components directory, which is why jest.config.mjs's `screens` project
 * now also matches that directory (see the testMatch entry).
 *
 * The recovery UI's "Go home" button uses expo-router's `router` singleton, so we
 * mock the module and assert the navigation rather than standing up a real router.
 */
import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { View } from 'react-native';
import { router } from 'expo-router';
import ErrorBoundary from '@/components/ErrorBoundary';

jest.mock('expo-router', () => ({
  router: {
    replace: jest.fn(),
    push: jest.fn(),
    back: jest.fn(),
    navigate: jest.fn(),
  },
}));

// A child that throws on first render when `shouldThrow` is set. The flag is
// controlled by the test so a "Retry" can re-render a child that no longer throws.
function ThrowingChild({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('boom');
  }
  return <View testID="child-ok" />;
}

describe('ErrorBoundary', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders its children untouched when no error is thrown', async () => {
    const { getByTestId } = await render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={false} />
      </ErrorBoundary>,
    );
    expect(getByTestId('child-ok')).toBeTruthy();
  });

  it('shows the recovery UI when a child throws (AC4a)', async () => {
    // Silence React's own "error occurred in <X>" logging so the assertion below
    // targets only the boundary's own log call.
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { getByTestId, getByText, queryByTestId } = await render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow />
      </ErrorBoundary>,
    );

    // The friendly fallback is shown; the crashed child is not.
    expect(getByTestId('error-boundary-fallback')).toBeTruthy();
    expect(getByText('Retry')).toBeTruthy();
    expect(getByText('Go home')).toBeTruthy();
    expect(queryByTestId('child-ok')).toBeNull();
  });

  it('logs the error and component stack when it catches one (AC3)', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow />
      </ErrorBoundary>,
    );
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('ErrorBoundary caught a render error'),
      expect.anything(),
      expect.anything(),
    );
  });

  it('Retry clears the error and re-renders the child (AC4b)', async () => {
    const { rerender, getByTestId, queryByTestId } = await render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow />
      </ErrorBoundary>,
    );

    // The fallback is shown; the crashed child never mounted.
    expect(queryByTestId('child-ok')).toBeNull();

    // Give the parent a child that no longer throws, then press "Retry". The
    // boundary's setState clears `hasError`, so it re-renders the new child.
    await rerender(
      <ErrorBoundary>
        <ThrowingChild shouldThrow={false} />
      </ErrorBoundary>,
    );
    await fireEvent.press(getByTestId('error-boundary-retry'));

    expect(getByTestId('child-ok')).toBeTruthy();
  });

  it('Go home navigates to the root route "/" (AC1)', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { getByTestId } = await render(
      <ErrorBoundary>
        <ThrowingChild shouldThrow />
      </ErrorBoundary>,
    );
    await fireEvent.press(getByTestId('error-boundary-home'));
    expect(jest.mocked(router.replace)).toHaveBeenCalledWith('/');
  });
});
