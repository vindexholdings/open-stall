/**
 * Pure account/auth rules shared by the app (and testable without a device).
 * Discovery is public; account features and contributions require sign-in.
 */
export const PUBLIC_FEATURES = ['discovery', 'map', 'filters', 'location-detail', 'navigation', 'offline-cache'] as const;
export const AUTH_REQUIRED_FEATURES = ['favorites', 'ratings', 'check-ins', 'submissions', 'reports', 'profile', 'premium'] as const;
export type PublicFeature = (typeof PUBLIC_FEATURES)[number];
export type AuthFeature = (typeof AUTH_REQUIRED_FEATURES)[number];

export function requiresAuth(feature: PublicFeature | AuthFeature): boolean {
  return (AUTH_REQUIRED_FEATURES as readonly string[]).includes(feature);
}

export const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 72; // bcrypt limit used by the auth backend
const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwerty123', 'qwertyuiop',
  'iloveyou1', 'letmein123', 'welcome123', 'admin1234', 'abc12345', '11111111', 'passw0rd', 'openstall',
]);

/** Returns an error message, or null when the email looks valid. The server remains the authority. */
export function validateEmail(email: string): string | null {
  const e = email.trim();
  if (e.length === 0) return 'Enter your email address.';
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return 'Enter a valid email address.';
  return null;
}

/** Length-based policy (no composition rules), plus a small common-password check. */
export function validatePassword(password: string, email?: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return 'That password is too common. Choose something harder to guess.';
  if (email && lower === email.trim().toLowerCase()) return 'Your password cannot be your email address.';
  if (/^(.)\1+$/.test(password)) return 'Choose a password with more variety.';
  return null;
}

type AuthErrorLike = { message?: string; code?: string; status?: number } | null | undefined;

export type AuthErrorKind =
  | 'invalid-credentials' | 'email-not-confirmed' | 'email-rate-limit' | 'rate-limit' | 'weak-password'
  | 'signup-disabled' | 'provider-disabled' | 'network' | 'other';

/**
 * Classifies an auth backend error from STRUCTURED fields first (code, status). Only the known structured email-limit code is `email-rate-limit`
 * (a definitive "the backend refused to send another email"); any other throttle is `rate-limit`. A transport failure is `network`: it is NOT a
 * definitive refusal, so callers must not claim anything was or was not sent. Free-text matching is a fallback for the SDK's thrown errors only,
 * and the text is never returned or rendered.
 */
export function classifyAuthError(err: AuthErrorLike): AuthErrorKind {
  const code = (err?.code ?? '').toLowerCase();
  const msg = (err?.message ?? '').toLowerCase();
  if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) return 'invalid-credentials';
  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) return 'email-not-confirmed';
  if (code === 'over_email_send_rate_limit' || msg.includes('email rate limit')) return 'email-rate-limit';
  if (code.includes('rate_limit') || err?.status === 429 || msg.includes('rate limit') || msg.includes('too many')) return 'rate-limit';
  if (code === 'weak_password' || msg.includes('password should')) return 'weak-password';
  if (code === 'signup_disabled' || msg.includes('signups not allowed')) return 'signup-disabled';
  if (code === 'provider_disabled' || msg.includes('provider is not enabled')) return 'provider-disabled';
  if (err?.status === 0 || msg.includes('network') || msg.includes('fetch') || msg.includes('load failed') || msg.includes('aborted')) return 'network'; // status 0 = no HTTP response was received
  return 'other';
}

const AUTH_MESSAGES: Record<AuthErrorKind, string> = {
  'invalid-credentials': 'Email or password is incorrect.',
  'email-not-confirmed': 'Confirm your email first: check your inbox for the link.',
  'email-rate-limit': 'We can’t send another email right now.',
  'rate-limit': 'Too many attempts. Wait a few minutes and try again.',
  'weak-password': 'Choose a stronger password (at least 8 characters).',
  'signup-disabled': 'New accounts are not available right now.',
  'provider-disabled': 'That sign-in method is not available yet.',
  network: 'Could not reach the server. Check your connection and try again.',
  other: 'Something went wrong. Please try again.',
};

/**
 * Friendly, non-leaking message for an auth backend error. Never echoes raw backend text, and does
 * not reveal whether an email has an account.
 */
export function authErrorMessage(err: AuthErrorLike): string {
  return AUTH_MESSAGES[classifyAuthError(err)];
}

/**
 * The practical next step for a failed request that was meant to SEND an email (sign-up, password reset). Honest by construction: a definitive
 * email throttle says nothing was sent by this attempt; a transport failure says we cannot tell. It never claims an email was sent, never says
 * whether an account exists, and promises no wait time (the backend does not give a trustworthy one). Other kinds have no extra help.
 */
export function emailFlowHelp(kind: AuthErrorKind): string | undefined {
  if (kind === 'email-rate-limit') return 'Emails are limited for a short time, so this attempt did not send one. Wait a little while, then tap Try again. If you already asked for one, check your inbox and spam folder first.';
  if (kind === 'network') return 'We can’t tell whether the email was sent. Check your connection, then tap Try again. If you already asked for one, check your inbox and spam folder first.';
  return undefined;
}

/** Internal-path-only redirect target (prevents open redirects via a `next` parameter). */
export function safeNextPath(next: string | null | undefined, fallback = '/'): string {
  if (typeof next !== 'string' || next.length === 0 || next.length > 200) return fallback;
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\') || /[\u0000-\u001f\u007f]/.test(next)) return fallback;
  if (next.startsWith('/auth/')) return fallback; // never bounce back into auth screens
  return next;
}

export type AuthCallbackFailure = 'expired' | 'unsupported' | 'failed';
export type AuthCallback =
  | { kind: 'code'; code: string }
  | { kind: 'error'; message: string; reason: AuthCallbackFailure }
  | { kind: 'none' };

/** Structured `error_code` values that mean "this emailed or sign-in link has expired, was already used, or its sign-in attempt is gone". */
const LINK_EXPIRED_CODES = new Set(['otp_expired', 'flow_state_expired', 'flow_state_not_found', 'bad_code_verifier']);

export const CALLBACK_MESSAGES: Record<AuthCallbackFailure, { title: string; message: string }> = {
  expired: {
    title: 'That link has expired or was already used',
    message: 'Links work once and stop working after a short time. Go back to sign in and request a new one: enter your email and tap Forgot password?',
  },
  unsupported: { title: 'That sign-in link is not supported', message: 'Go back to sign in and try again.' },
  failed: { title: 'Sign-in was cancelled or failed', message: 'Try signing in again. If it keeps failing, request a new link from the sign-in screen.' },
};

/** Classifies a callback failure from STRUCTURED parameters only. The free-text description is never read for meaning beyond this and never rendered. */
export function classifyCallbackFailure(p: { error?: string | null; error_code?: string | null }): AuthCallbackFailure {
  const code = (p.error_code ?? '').toLowerCase();
  if (LINK_EXPIRED_CODES.has(code)) return 'expired';
  return 'failed';
}

const CODE = /^[A-Za-z0-9._~-]{8,512}$/;

/**
 * Parses an auth return URL (custom scheme, Expo Go, or web). Accepts only the PKCE `code` on the
 * `auth/callback` path; token-in-fragment (implicit flow) responses are rejected.
 */
export function parseAuthCallback(url: string): AuthCallback {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { kind: 'none' };
  }
  const path = `${u.host}${u.pathname}`.replace(/^\/+/, '').replace(/\/+$/, '');
  if (!(path === 'auth/callback' || path.endsWith('/auth/callback'))) return { kind: 'none' };
  if (/access_token=|refresh_token=/.test(u.hash) || u.searchParams.has('access_token')) {
    return { kind: 'error', message: 'That sign-in link is not supported. Please try again.', reason: 'unsupported' };
  }
  if (u.searchParams.get('error') || u.searchParams.get('error_description')) {
    const reason = classifyCallbackFailure({ error: u.searchParams.get('error'), error_code: u.searchParams.get('error_code') });
    return { kind: 'error', message: reason === 'expired' ? CALLBACK_MESSAGES.expired.title : 'Sign-in was cancelled or failed. Please try again.', reason };
  }
  const code = u.searchParams.get('code');
  if (code && CODE.test(code)) return { kind: 'code', code };
  return { kind: 'none' };
}
