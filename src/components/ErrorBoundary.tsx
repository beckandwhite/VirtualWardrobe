import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { log } from '@/log';

// #117 — app-wide render-error boundary.
//
// Without this, any unhandled render error in any screen propagates to Expo's
// default crash screen: the user loses all context and has no recovery path.
// This boundary sits above the navigation tree (see app/_layout.tsx). When a
// descendant throws while rendering it (1) moves into a failed state, (2) logs
// the error + React component stack, and (3) shows a friendly recovery UI with
// "Go home" and "Retry" instead of a hard crash.
//
// It must be a *class* component — that is the only React construct that can
// catch render errors thrown by descendants. Because a class cannot call the
// i18n `t()` hook, and because a crash boundary must never itself depend on a
// context that might be the very thing that failed, the copy is hardcoded
// English — the path AC1 explicitly permits "if i18n context is unavailable at
// the boundary level".
//
// AC3: `componentDidCatch` is the single hook point for the future structured
// logger (#98) — it prints both the error and the component stack.

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
}

export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = {
    hasError: false,
  };

  // AC1: flip into the failed state on the first render error.
  static getDerivedStateFromError(): Partial<State> {
    return { hasError: true };
  }

  // AC3: log the error and the component stack. This is the integration point
  // for the future structured logger (#98).
  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    log.error('ErrorBoundary', 'caught a render error', error, {
      componentStack: info.componentStack,
    });
  }

  // AC1: "Retry" clears the error state so React re-renders the children.
  handleRetry = (): void => {
    this.setState({ hasError: false });
  };

  // AC1: "Go home" navigates to the root route, discarding the crashed screen
  // from the stack. `router` is expo-router's singleton (not a hook), so it is
  // safe to call from this class's event handler.
  handleGoHome = (): void => {
    router.replace('/');
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <View testID="error-boundary-fallback" style={styles.container}>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.message}>
            The app hit an unexpected error. You can try again, or go back to the home screen.
          </Text>
          <View style={styles.row}>
            <Pressable
              testID="error-boundary-retry"
              onPress={this.handleRetry}
              style={styles.retryButton}
              accessibilityRole="button"
            >
              <Text style={styles.buttonLabel}>Retry</Text>
            </Pressable>
            <Pressable
              testID="error-boundary-home"
              onPress={this.handleGoHome}
              style={styles.homeButton}
              accessibilityRole="button"
            >
              <Text style={styles.homeLabel}>Go home</Text>
            </Pressable>
          </View>
        </View>
      );
    }

    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  message: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 24,
    opacity: 0.7,
  },
  row: {
    flexDirection: 'row',
  },
  retryButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    marginRight: 12,
  },
  homeButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#0a84ff',
  },
  buttonLabel: {
    fontSize: 15,
    fontWeight: 'bold',
  },
  homeLabel: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#ffffff',
  },
});
