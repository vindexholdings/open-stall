import { describe, expect, it } from 'vitest';
import {
  AUTH_REQUIRED_FEATURES, CALLBACK_MESSAGES, PUBLIC_FEATURES, authErrorMessage, classifyAuthError, classifyCallbackFailure, emailFlowHelp, parseAuthCallback, requiresAuth, safeNextPath, validateEmail, validatePassword,
} from './auth';

describe('feature gating', () => {
  it('discovery stays public; account features and contributions require sign-in', () => {
    for (const f of PUBLIC_FEATURES) expect(requiresAuth(f)).toBe(false);
    for (const f of AUTH_REQUIRED_FEATURES) expect(requiresAuth(f)).toBe(true);
    expect(AUTH_REQUIRED_FEATURES).toEqual(expect.arrayContaining(['favorites', 'submissions', 'ratings', 'reports']));
  });
});

describe('validateEmail / validatePassword', () => {
  it('validates emails', () => {
    expect(validateEmail('')).toContain('Enter');
    expect(validateEmail('not-an-email')).toContain('valid');
    expect(validateEmail('a@b')).toContain('valid');
    expect(validateEmail('a b@c.com')).toContain('valid');
    expect(validateEmail(`${'a'.repeat(250)}@x.com`)).toContain('valid');
    expect(validateEmail('  person@example.com ')).toBeNull();
  });
  it('enforces length, rejects common/identical passwords, accepts passphrases', () => {
    expect(validatePassword('short')).toContain('at least 8');
    expect(validatePassword('x'.repeat(73))).toContain('at most');
    expect(validatePassword('Password123')).toContain('too common');
    expect(validatePassword('person@example.com', 'person@example.com')).toContain('email');
    expect(validatePassword('aaaaaaaaaa')).toContain('variety');
    expect(validatePassword('correct horse battery staple')).toBeNull();
  });
});

describe('authErrorMessage', () => {
  it('maps known errors without leaking backend text or account existence', () => {
    expect(authErrorMessage({ code: 'invalid_credentials' })).toBe('Email or password is incorrect.');
    expect(authErrorMessage({ message: 'Invalid login credentials' })).toBe('Email or password is incorrect.');
    expect(authErrorMessage({ code: 'email_not_confirmed' })).toContain('Confirm your email');
    expect(authErrorMessage({ status: 429 })).toContain('Too many attempts');
    expect(authErrorMessage({ code: 'over_email_send_rate_limit' })).toBe('We can’t send another email right now.');
    expect(authErrorMessage({ code: 'over_request_rate_limit' })).toContain('Too many attempts');
    expect(authErrorMessage({ code: 'weak_password' })).toContain('stronger');
    expect(authErrorMessage({ code: 'provider_disabled' })).toContain('not available');
    expect(authErrorMessage({ message: 'TypeError: Network request failed' })).toContain('connection');
    const generic = authErrorMessage({ message: 'duplicate key value violates unique constraint users_email_key' });
    expect(generic).toBe('Something went wrong. Please try again.');
    expect(generic).not.toContain('users_email_key');
    expect(authErrorMessage(null)).toBe('Something went wrong. Please try again.');
  });
});

describe('classifyAuthError / emailFlowHelp', () => {
  it('tells the structured email limit apart from other throttles and from transport failures', () => {
    expect(classifyAuthError({ code: 'over_email_send_rate_limit', status: 429 })).toBe('email-rate-limit');
    expect(classifyAuthError({ code: 'OVER_EMAIL_SEND_RATE_LIMIT' })).toBe('email-rate-limit');
    expect(classifyAuthError({ message: 'email rate limit exceeded' })).toBe('email-rate-limit');
    expect(classifyAuthError({ code: 'over_request_rate_limit', status: 429 })).toBe('rate-limit');
    expect(classifyAuthError({ status: 429 })).toBe('rate-limit');
    expect(classifyAuthError({ message: 'Failed to fetch' })).toBe('network');
    expect(classifyAuthError({ status: 0, message: '' })).toBe('network');
    expect(classifyAuthError({ message: 'TypeError: Load failed' })).toBe('network');
    expect(classifyAuthError({ message: 'something unrelated', status: 500 })).toBe('other');
    expect(classifyAuthError(null)).toBe('other');
    expect(classifyAuthError({ code: 'invalid_credentials' })).toBe('invalid-credentials');
  });
  it('a definitive throttle and an unknown outcome get different, honest help; other errors get none', () => {
    const t = emailFlowHelp('email-rate-limit') ?? '';
    const n = emailFlowHelp('network') ?? '';
    expect(t).toMatch(/did not send one/i);
    expect(n).toMatch(/can’t tell whether/i);
    expect(t).not.toBe(n);
    for (const x of [t, n]) {
      expect(x).toMatch(/Try again/);
      expect(x).toMatch(/inbox and spam/i);
      expect(x).not.toMatch(/we sent|was sent to|has been sent|account exists|no account|\d+ (seconds|minutes|hours)|in \d+/i); // never claims a send, never reveals an account, never invents a wait
    }
    for (const k of ['invalid-credentials', 'email-not-confirmed', 'rate-limit', 'weak-password', 'signup-disabled', 'provider-disabled', 'other'] as const) expect(emailFlowHelp(k)).toBeUndefined();
  });
  it('never returns backend text, tokens, links or addresses, whatever the error says', () => {
    const hostile = { code: 'over_email_send_rate_limit', status: 429, message: 'email rate limit exceeded for victim@example.com token=SECRET123 https://evil.example/confirm?token=abc' };
    for (const out of [authErrorMessage(hostile), emailFlowHelp(classifyAuthError(hostile)) ?? '']) {
      expect(out).not.toMatch(/victim|SECRET123|evil\.example|token=|@/);
    }
  });
});

describe('classifyCallbackFailure and callback messages', () => {
  it('uses the structured error_code only', () => {
    for (const c of ['otp_expired', 'OTP_EXPIRED', 'flow_state_expired', 'flow_state_not_found', 'bad_code_verifier']) expect(classifyCallbackFailure({ error: 'access_denied', error_code: c })).toBe('expired');
    expect(classifyCallbackFailure({ error: 'access_denied' })).toBe('failed');
    expect(classifyCallbackFailure({ error: 'server_error', error_code: 'something_else' })).toBe('failed');
    expect(classifyCallbackFailure({})).toBe('failed');
  });
  it('parseAuthCallback carries a reason and still never echoes the description', () => {
    const e = parseAuthCallback('openstall://auth/callback?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired+victim%40example.com');
    expect(e).toMatchObject({ kind: 'error', reason: 'expired' });
    expect(JSON.stringify(e)).not.toMatch(/victim|invalid or has expired/);
    expect(parseAuthCallback('openstall://auth/callback?error=access_denied')).toMatchObject({ kind: 'error', reason: 'failed' });
    expect(parseAuthCallback('openstall://auth/callback?access_token=abc')).toMatchObject({ kind: 'error', reason: 'unsupported' });
  });
  it('the expired copy points back to sign-in and a new link, with no sensitive content', () => {
    expect(CALLBACK_MESSAGES.expired.title).toMatch(/expired or was already used/);
    expect(CALLBACK_MESSAGES.expired.message).toMatch(/sign in and request a new one/i);
    for (const m of Object.values(CALLBACK_MESSAGES)) expect(`${m.title} ${m.message}`).not.toMatch(/token|code=|@/i);
  });
});

describe('safeNextPath (no open redirects)', () => {
  it('accepts internal paths only', () => {
    expect(safeNextPath('/favorites')).toBe('/favorites');
    expect(safeNextPath('/location/abc?view=1')).toBe('/location/abc?view=1');
    for (const bad of ['//evil.com', 'https://evil.com', '/\\evil.com', 'javascript:alert(1)', '', null, undefined, '/a\nb', '/auth/sign-in', 'x'.repeat(300)]) {
      expect(safeNextPath(bad as string)).toBe('/');
    }
    expect(safeNextPath('//evil.com', '/home')).toBe('/home');
  });
});

describe('parseAuthCallback', () => {
  const code = 'abcdEFGH1234-_.~';
  it('accepts the PKCE code on the callback path for custom scheme, Expo Go and web URLs', () => {
    for (const u of [`openstall://auth/callback?code=${code}`, `exp://192.168.1.2:8081/--/auth/callback?code=${code}`, `http://localhost:8081/auth/callback?code=${code}`, `https://app.example.com/auth/callback/?code=${code}`]) {
      expect(parseAuthCallback(u)).toEqual({ kind: 'code', code });
    }
  });
  it('ignores other paths and malformed codes', () => {
    expect(parseAuthCallback(`openstall://location/abc?code=${code}`)).toEqual({ kind: 'none' });
    expect(parseAuthCallback(`openstall://xauth/callback?code=${code}`)).toEqual({ kind: 'none' });
    expect(parseAuthCallback('openstall://auth/callback?code=short')).toEqual({ kind: 'none' });
    expect(parseAuthCallback('openstall://auth/callback?code=<script>alert(1)</script>')).toEqual({ kind: 'none' });
    expect(parseAuthCallback('not a url')).toEqual({ kind: 'none' });
  });
  it('rejects implicit-flow tokens and surfaces provider errors generically', () => {
    expect(parseAuthCallback('openstall://auth/callback#access_token=abc&refresh_token=def').kind).toBe('error');
    expect(parseAuthCallback('openstall://auth/callback?access_token=abc').kind).toBe('error');
    const err = parseAuthCallback('openstall://auth/callback?error=access_denied&error_description=secret+detail');
    expect(err.kind).toBe('error');
    expect(JSON.stringify(err)).not.toContain('secret');
  });
});
