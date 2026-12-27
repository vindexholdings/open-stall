import { describe, expect, it } from 'vitest';
import {
  AUTH_REQUIRED_FEATURES, CALLBACK_MESSAGES, PUBLIC_FEATURES, authErrorMessage, classifyAuthError, classifyCallbackFailure, classifyExchangeFailure, emailFlowHelp, parseAuthCallback, requiresAuth, safeNextPath, validateEmail, validatePassword,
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
  it('structured code and status win; the email limit is definitive only for a real structured 429/code', () => {
    expect(classifyAuthError({ code: 'over_email_send_rate_limit', status: 429 })).toBe('email-rate-limit');
    expect(classifyAuthError({ code: 'OVER_EMAIL_SEND_RATE_LIMIT' })).toBe('email-rate-limit'); // structured code, no status
    expect(classifyAuthError({ code: 'over_request_rate_limit', status: 429 })).toBe('rate-limit');
    expect(classifyAuthError({ status: 429 })).toBe('rate-limit');
    expect(classifyAuthError({ code: 'invalid_credentials' })).toBe('invalid-credentials');
    expect(classifyAuthError({ code: 'weak_password', status: 422 })).toBe('weak-password');
  });
  it('a missing HTTP response (status 0) is always uncertain, whatever the code or text claim', () => {
    expect(classifyAuthError({ status: 0, message: '' })).toBe('network');
    expect(classifyAuthError({ status: 0, message: 'Network failed after email rate limit text' })).toBe('network');
    expect(classifyAuthError({ status: 0, code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' })).toBe('network');
    expect(classifyAuthError({ status: 0, message: 'Invalid login credentials email not confirmed too many requests' })).toBe('network');
  });
  it('contradictory response metadata is not trusted: an email-limit code on a non-429 status is just another error', () => {
    expect(classifyAuthError({ code: 'over_email_send_rate_limit', status: 500 })).toBe('other');
    expect(classifyAuthError({ code: 'over_request_rate_limit', status: 200 })).toBe('other');
  });
  it('free text is consulted only when there is no code and no status, transport words win, and text can never be the definitive email limit', () => {
    expect(classifyAuthError({ message: 'email rate limit exceeded' })).toBe('rate-limit'); // message-only is NOT proof of a refusal to send
    expect(classifyAuthError({ message: 'Network request failed: email rate limit exceeded, too many requests' })).toBe('network');
    expect(classifyAuthError({ message: 'TypeError: Failed to fetch (over_email_send_rate_limit)' })).toBe('network');
    expect(classifyAuthError({ message: 'Failed to fetch' })).toBe('network');
    expect(classifyAuthError({ message: 'TypeError: Load failed' })).toBe('network');
    expect(classifyAuthError({ message: 'Invalid login credentials' })).toBe('invalid-credentials');
    // a response status exists, so its text is never used
    expect(classifyAuthError({ status: 500, message: 'email rate limit exceeded, failed to fetch' })).toBe('other');
    expect(classifyAuthError({ status: 400, message: 'invalid login credentials' })).toBe('other');
    expect(classifyAuthError({ message: 'something unrelated' })).toBe('other');
    expect(classifyAuthError({ code: 'some_unknown_code' })).toBe('other');
    expect(classifyAuthError(null)).toBe('other');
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

describe('link failures: explicit expiry only for structured evidence', () => {
  it('classifyExchangeFailure: structured expiry and unusable codes, everything else incomplete', () => {
    expect(classifyExchangeFailure({ code: 'otp_expired', status: 403 })).toBe('expired');
    expect(classifyExchangeFailure({ code: 'FLOW_STATE_EXPIRED', status: 400 })).toBe('expired');
    for (const c of ['flow_state_not_found', 'bad_code_verifier', 'validation_failed', 'bad_oauth_state', 'bad_oauth_callback']) expect(classifyExchangeFailure({ code: c, status: 400 })).toBe('unusable');
    // server, transport, unknown and unrecognised failures never claim expiry or use
    expect(classifyExchangeFailure({ status: 503, code: 'unexpected_failure' })).toBe('incomplete');
    expect(classifyExchangeFailure({ status: 500, code: 'otp_expired' })).toBe('incomplete'); // contradictory: a 5xx is not an expiry
    expect(classifyExchangeFailure({ status: 0, message: 'Failed to fetch' })).toBe('incomplete');
    expect(classifyExchangeFailure({ status: 400, code: 'bad_code' })).toBe('incomplete');
    expect(classifyExchangeFailure({ message: 'link has expired' })).toBe('incomplete'); // free text is never evidence
    expect(classifyExchangeFailure(null)).toBe('incomplete');
  });
  it('classifyCallbackFailure uses structured parameters only', () => {
    expect(classifyCallbackFailure({ error: 'access_denied', error_code: 'otp_expired' })).toBe('expired');
    expect(classifyCallbackFailure({ error: 'access_denied', error_code: 'flow_state_not_found' })).toBe('unusable');
    expect(classifyCallbackFailure({ error: 'server_error', error_code: 'unexpected_failure' })).toBe('incomplete');
    expect(classifyCallbackFailure({ error: 'server_error' })).toBe('incomplete');
    expect(classifyCallbackFailure({ error: 'temporarily_unavailable' })).toBe('incomplete');
    expect(classifyCallbackFailure({ error: 'access_denied' })).toBe('denied');
    expect(classifyCallbackFailure({})).toBe('denied');
  });
  it('parseAuthCallback carries a reason and never echoes the description', () => {
    const e = parseAuthCallback('openstall://auth/callback?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired+victim%40example.com');
    expect(e).toMatchObject({ kind: 'error', reason: 'expired' });
    expect(JSON.stringify(e)).not.toMatch(/victim|invalid or has expired/);
    expect(parseAuthCallback('openstall://auth/callback?error=access_denied')).toMatchObject({ kind: 'error', reason: 'denied' });
    expect(parseAuthCallback('openstall://auth/callback?error=server_error&error_code=unexpected_failure')).toMatchObject({ kind: 'error', reason: 'incomplete' });
    expect(parseAuthCallback('openstall://auth/callback?access_token=abc')).toMatchObject({ kind: 'error', reason: 'unsupported' });
  });
  it('the copy: explicit only where evidenced, a timeout never claims expiry or use, recovery is guidance not a resend, Back to sign in always applies', () => {
    expect(CALLBACK_MESSAGES.expired.title).toMatch(/expired or is no longer valid/);
    expect(`${CALLBACK_MESSAGES.incomplete.title} ${CALLBACK_MESSAGES.incomplete.message}`).not.toMatch(/already used|was used|has expired or was/i);
    expect(CALLBACK_MESSAGES.incomplete.message).toMatch(/may have expired/i);
    expect(CALLBACK_MESSAGES.unusable.message).toMatch(/may have expired or already been used/i);
    for (const k of ['expired', 'unusable', 'incomplete'] as const) {
      expect(CALLBACK_MESSAGES[k].message).toMatch(/go back to sign in/i);
      expect(CALLBACK_MESSAGES[k].message).toMatch(/If you were resetting your password/); // conditional recovery guidance, not a confirmation resend
      expect(CALLBACK_MESSAGES[k].message).not.toMatch(/confirmation|resend/i);
    }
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
