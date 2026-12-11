import { createElement, type ComponentType } from 'react';

/**
 * App feedback needs backend functions (submit_feedback, list_my_feedback, get_my_feedback) that are NOT in the applied migrations
 * (supabase/feedback-wip only). So the feedback surfaces are OFF in every build unless the build says its backend has them:
 * EXPO_PUBLIC_FEEDBACK must be exactly `1`. The local test suites that run their own mock backend with these functions set it;
 * the QA mock launcher and a beta build do not. Turning it on for a hosted build is a separate, approved backend decision
 * (the beta configuration guard rejects it unless that approval is stated explicitly).
 * The literal `process.env.EXPO_PUBLIC_*` access is required: Expo inlines only that exact form at build time.
 */
export function feedbackAvailable(flag: string | undefined = process.env.EXPO_PUBLIC_FEEDBACK): boolean {
  return flag === '1';
}

/**
 * Pure gate (no React Native imports, so it is unit-testable): returns a component that renders `Inner` only when `available()` is true,
 * and otherwise renders `Fallback` instead. `Inner` is never created in the second case, so its effects and requests never exist.
 */
export function gated<P extends object>(Inner: ComponentType<P>, Fallback: ComponentType, available: () => boolean = feedbackAvailable): ComponentType<P> {
  function Gated(props: P) {
    return available() ? createElement(Inner, props) : createElement(Fallback);
  }
  Gated.displayName = `Gated(${Inner.displayName ?? Inner.name ?? 'Screen'})`;
  return Gated;
}
