import { describe, expect, it, vi } from 'vitest';
import {
  completeAuthCallback, requestPasswordReset, setNewPassword, signInWithApple, signInWithEmail, signInWithGoogleNative,
  signInWithGoogleWeb, signOut, signUpWithEmail, type AuthClientLike,
} from './authService';

// Fake auth backend: no network. Records calls so tests can assert what was (not) sent.
function fake(overrides: Partial<AuthClientLike['auth']> = {}) {
  const ok = { data: { session: { x: 1 }, url: 'https://provider.test/auth', user: null }, error: null };
  const auth: AuthClientLike['auth'] = {
    signInWithPassword: vi.fn(async () => ok),
    signUp: vi.fn(async () => ({ ...ok, data: { session: null } })),
    signOut: vi.fn(async () => ({ error: null })),
    resetPasswordForEmail: vi.fn(async () => ({ error: null })),
    updateUser: vi.fn(async () => ({ error: null })),
    signInWithOAuth: vi.fn(async () => ok),
    exchangeCodeForSession: vi.fn(async () => ({ error: null })),
    signInWithIdToken: vi.fn(async () => ({ error: null })),
    ...overrides,
  } as AuthClientLike['auth'];
  return { client: { auth } as AuthClientLike, auth };
}
const GOOD_PW = 'correct horse battery staple';

describe('email sign-in', () => {
  it('validates before calling the backend', async () => {
    const { client, auth } = fake();
    expect((await signInWithEmail(client, 'nope', GOOD_PW)).ok).toBe(false);
    expect((await signInWithEmail(client, 'a@b.co', '')).ok).toBe(false);
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });
  it('signs in, trimming the email', async () => {
    const { client, auth } = fake();
    expect(await signInWithEmail(client, ' a@b.co ', GOOD_PW)).toEqual({ ok: true });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@b.co', password: GOOD_PW });
  });
  it('shows one generic message for bad credentials and survives network failures', async () => {
    const bad = fake({ signInWithPassword: vi.fn(async () => ({ data: { session: null }, error: { code: 'invalid_credentials' } })) });
    expect(await signInWithEmail(bad.client, 'a@b.co', 'wrongpassword')).toEqual({ ok: false, message: 'Email or password is incorrect.', kind: 'invalid-credentials' });
    const down = fake({ signInWithPassword: vi.fn(async () => { throw new Error('Network request failed'); }) });
    const r = await signInWithEmail(down.client, 'a@b.co', GOOD_PW);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toContain('connection');
  });
});

describe('email sign-up', () => {
  it('enforces the password policy client-side and reports email confirmation', async () => {
    const { client, auth } = fake();
    expect((await signUpWithEmail(client, 'a@b.co', 'short', 'openstall://auth/callback')).ok).toBe(false);
    expect((await signUpWithEmail(client, 'a@b.co', 'Password123', 'openstall://auth/callback')).ok).toBe(false);
    expect(auth.signUp).not.toHaveBeenCalled();
    expect(await signUpWithEmail(client, 'a@b.co', GOOD_PW, 'openstall://auth/callback')).toEqual({ ok: true, needsEmailConfirmation: true });
    expect(auth.signUp).toHaveBeenCalledWith({ email: 'a@b.co', password: GOOD_PW, options: { emailRedirectTo: 'openstall://auth/callback' } });
  });
  it('signed in immediately when confirmations are off', async () => {
    const { client } = fake({ signUp: vi.fn(async () => ({ data: { session: { x: 1 } }, error: null })) });
    expect(await signUpWithEmail(client, 'a@b.co', GOOD_PW, 'x')).toEqual({ ok: true, needsEmailConfirmation: false });
  });
});

describe('password reset / update', () => {
  it('answers identically for any valid email (no account enumeration) but surfaces rate limits', async () => {
    const { client } = fake();
    expect(await requestPasswordReset(client, 'a@b.co', 'x')).toEqual({ ok: true });
    const limited = fake({ resetPasswordForEmail: vi.fn(async () => ({ error: { status: 429 } })) });
    expect((await requestPasswordReset(limited.client, 'a@b.co', 'x')).ok).toBe(false);
    const other = fake({ resetPasswordForEmail: vi.fn(async () => ({ error: { message: 'User not found' } })) });
    expect(await requestPasswordReset(other.client, 'a@b.co', 'x')).toEqual({ ok: true });
    expect((await requestPasswordReset(client, 'bad', 'x')).ok).toBe(false);
  });
  it('validates a new password before sending it', async () => {
    const { client, auth } = fake();
    expect((await setNewPassword(client, 'short')).ok).toBe(false);
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(await setNewPassword(client, GOOD_PW)).toEqual({ ok: true });
  });
});

describe('email-sending failures (sign-up and reset) are honest and leak nothing', () => {
  const HOSTILE = { code: 'over_email_send_rate_limit', status: 429, message: 'email rate limit exceeded for victim@example.com token=SECRET123 https://evil.example/confirm' };
  const RETRYABLE = ['sign-up', 'reset'] as const;
  const run = async (which: (typeof RETRYABLE)[number], error: object | null, thrown?: Error) => {
    const rej = thrown ? vi.fn(async () => { throw thrown; }) : null;
    const f = which === 'sign-up'
      ? fake({ signUp: (rej ?? vi.fn(async () => ({ data: { session: null }, error }))) as never })
      : fake({ resetPasswordForEmail: (rej ?? vi.fn(async () => ({ error }))) as never });
    const r = which === 'sign-up' ? await signUpWithEmail(f.client, 'a@b.co', GOOD_PW, 'x') : await requestPasswordReset(f.client, 'a@b.co', 'x');
    const calls = (which === 'sign-up' ? f.auth.signUp : f.auth.resetPasswordForEmail) as ReturnType<typeof vi.fn>;
    return { r, calls };
  };
  for (const which of RETRYABLE) {
    it(`${which}: the structured email limit is a definitive throttle with the specific explanation and help; no raw backend text; one request`, async () => {
      const { r, calls } = await run(which, HOSTILE);
      expect(r).toMatchObject({ ok: false, kind: 'email-rate-limit', message: 'We can’t send another email right now.' });
      expect((r as { help?: string }).help).toMatch(/did not send one/);
      expect(JSON.stringify(r)).not.toMatch(/victim|SECRET123|evil\.example|@/);
      expect(calls).toHaveBeenCalledTimes(1); // no automatic retry
    });
    it(`${which}: a plain 429 is a generic throttle (not the email explanation)`, async () => {
      const { r } = await run(which, { status: 429, code: 'over_request_rate_limit' });
      expect(r).toMatchObject({ ok: false, kind: 'rate-limit' });
      expect((r as { help?: string }).help).toBeUndefined();
    });
    it(`${which}: a returned transport error is uncertain, never a throttle and never a claim of sending`, async () => {
      const { r } = await run(which, { status: 0, message: 'Failed to fetch' });
      expect(r).toMatchObject({ ok: false, kind: 'network' });
      expect((r as { help?: string }).help).toMatch(/can’t tell whether/);
      expect(JSON.stringify(r)).not.toMatch(/we sent|has been sent|was sent to/i);
    });
    it(`${which}: a thrown transport error is uncertain in the same way`, async () => {
      const { r, calls } = await run(which, null, new TypeError('Network request failed'));
      expect(r).toMatchObject({ ok: false, kind: 'network' });
      expect((r as { help?: string }).help).toMatch(/can’t tell whether/);
      expect(calls).toHaveBeenCalledTimes(1);
    });
  }
  for (const which of RETRYABLE) {
    it(`${which}: transport failures whose text mentions email or rate limits stay UNCERTAIN (one call, no send or non-send claim)`, async () => {
      const returned = await run(which, { status: 0, message: 'Network failed after email rate limit text over_email_send_rate_limit' });
      expect(returned.r).toMatchObject({ ok: false, kind: 'network' });
      expect((returned.r as { help?: string }).help).toMatch(/can’t tell whether/);
      expect((returned.r as { help?: string }).help).not.toMatch(/did not send one/);
      expect(returned.calls).toHaveBeenCalledTimes(1);
      const thrown = await run(which, null, new TypeError('Failed to fetch: email rate limit exceeded, too many requests'));
      expect(thrown.r).toMatchObject({ ok: false, kind: 'network' });
      expect((thrown.r as { help?: string }).help).toMatch(/can’t tell whether/);
      expect(thrown.calls).toHaveBeenCalledTimes(1);
    });
    it(`${which}: a message-only throttle phrase is at most a generic throttle, never the definitive "did not send one"`, async () => {
      const { r } = await run(which, { message: 'email rate limit exceeded' });
      expect(r).toMatchObject({ ok: false, kind: 'rate-limit' });
      expect((r as { help?: string }).help).toBeUndefined();
    });
  }
  it('reset stays account-neutral for a server error whose text merely contains letters like "rate" ("generate")', async () => {
    expect((await run('reset', { status: 500, message: 'Failed to generate recovery link' })).r).toEqual({ ok: true });
  });
  it('reset still answers account-neutrally for any other error, and success never says anything about sending', async () => {
    for (const error of [{ message: 'User not found', status: 400 }, { message: 'Error sending recovery email', status: 500 }, { code: 'user_not_found' }]) {
      expect((await run('reset', error)).r).toEqual({ ok: true });
    }
    expect((await run('reset', null)).r).toEqual({ ok: true });
  });
  it('sign-in failures keep their ordinary messages and carry no email help', async () => {
    const { client } = fake({ signInWithPassword: vi.fn(async () => ({ data: { session: null }, error: { status: 429, code: 'over_request_rate_limit' } })) as never });
    const r = await signInWithEmail(client, 'a@b.co', GOOD_PW);
    expect(r).toMatchObject({ ok: false, kind: 'rate-limit', message: 'Too many attempts. Wait a few minutes and try again.' });
    expect((r as { help?: string }).help).toBeUndefined();
  });
});

describe('callback handling (PKCE only)', () => {
  const code = 'abcdEFGH1234-_.~';
  it('exchanges a valid code and rejects tokens, errors, and foreign paths without calling the backend', async () => {
    const { client, auth } = fake();
    expect(await completeAuthCallback(client, `openstall://auth/callback?code=${code}`)).toEqual({ ok: true });
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith(code);
    for (const url of ['openstall://auth/callback#access_token=a&refresh_token=b', 'openstall://auth/callback?error=access_denied', 'openstall://other?code=' + code, 'garbage']) {
      expect((await completeAuthCallback(client, url)).ok).toBe(false);
    }
    expect((auth.exchangeCodeForSession as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });
  it('exchange failures: explicit expiry or unusable copy only for structured evidence; everything else is incomplete and never claims the link was used', async () => {
    const url = `openstall://auth/callback?code=${code}`;
    const cases: [string, object | null, string][] = [
      ['structured otp_expired', { code: 'otp_expired', status: 403, message: 'Email link is invalid or has expired victim@example.com token=SECRET123' }, 'link-expired'],
      ['structured flow_state_expired', { code: 'flow_state_expired', status: 400 }, 'link-expired'],
      ['structured flow_state_not_found', { code: 'flow_state_not_found', status: 404, message: 'invalid flow state, no valid flow state found for victim@example.com' }, 'link-unusable'],
      ['structured bad_code_verifier', { code: 'bad_code_verifier', status: 400 }, 'link-unusable'],
      ['a 503 server failure', { code: 'unexpected_failure', status: 503 }, 'link-incomplete'],
      ['a 500 that mentions expiry in text', { status: 500, message: 'link has expired' }, 'link-incomplete'],
      ['a returned transport error', { status: 0, message: 'Failed to fetch' }, 'link-incomplete'],
      ['an unrecognised 400', { code: 'bad_code', status: 400 }, 'link-incomplete'],
      ['an error with no fields', {}, 'link-incomplete'],
    ];
    for (const [name, error, kind] of cases) {
      const f = fake({ exchangeCodeForSession: vi.fn(async () => ({ error })) as never });
      const r = await completeAuthCallback(f.client, url);
      expect(r, name).toMatchObject({ ok: false, kind });
      expect(JSON.stringify(r), name).not.toMatch(/victim|SECRET123|flow state|invalid or has expired/);
      expect(f.auth.exchangeCodeForSession, name).toHaveBeenCalledTimes(1); // no retry
      if (kind === 'link-incomplete') expect((r as { message: string }).message, name).toBe('We couldn’t finish signing you in');
    }
    const thrown = fake({ exchangeCodeForSession: vi.fn(async () => { throw new TypeError('Network request failed'); }) });
    const t = await completeAuthCallback(thrown.client, url);
    expect(t).toMatchObject({ ok: false });
    expect((t as { kind?: string }).kind).toBe('network'); // the screen treats any non-link kind as incomplete
    expect(thrown.auth.exchangeCodeForSession).toHaveBeenCalledTimes(1);
  });
});

describe('Google', () => {
  it('native: opens the provider URL in an auth session, then exchanges the returned code', async () => {
    const { client, auth } = fake();
    const open = vi.fn(async () => ({ type: 'success', url: 'openstall://auth/callback?code=abcdEFGH1234' }));
    expect(await signInWithGoogleNative(client, 'openstall://auth/callback', open)).toEqual({ ok: true });
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({ provider: 'google', options: { redirectTo: 'openstall://auth/callback', skipBrowserRedirect: true } });
    expect(open).toHaveBeenCalledWith('https://provider.test/auth', 'openstall://auth/callback');
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('abcdEFGH1234');
  });
  it('native: a dismissed browser is a quiet cancel, not an error', async () => {
    const { client, auth } = fake();
    const r = await signInWithGoogleNative(client, 'x', async () => ({ type: 'cancel' }));
    expect(r).toMatchObject({ ok: false, cancelled: true });
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });
  it('native: a disabled provider shows a friendly message', async () => {
    const { client } = fake({ signInWithOAuth: vi.fn(async () => ({ data: { url: null }, error: { code: 'provider_disabled' } })) });
    const r = await signInWithGoogleNative(client, 'x', vi.fn());
    expect(!r.ok && r.message).toContain('not available');
  });
  it('web: redirects without skipping the browser redirect', async () => {
    const { client, auth } = fake();
    await signInWithGoogleWeb(client, 'http://localhost:8081/auth/callback');
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({ provider: 'google', options: { redirectTo: 'http://localhost:8081/auth/callback' } });
  });
});

describe('Apple', () => {
  const deps = (token: string | null = 'id-token') => ({
    randomHex: vi.fn(async () => 'raw-nonce'),
    sha256Hex: vi.fn(async (v: string) => `sha(${v})`),
    requestCredential: vi.fn(async () => ({ identityToken: token })),
  });
  it('sends the HASHED nonce to Apple and the RAW nonce to the backend', async () => {
    const { client, auth } = fake();
    const d = deps();
    expect(await signInWithApple(client, d)).toEqual({ ok: true });
    expect(d.requestCredential).toHaveBeenCalledWith('sha(raw-nonce)');
    expect(auth.signInWithIdToken).toHaveBeenCalledWith({ provider: 'apple', token: 'id-token', nonce: 'raw-nonce' });
  });
  it('handles cancel quietly and a missing token as an error without calling the backend', async () => {
    const { client, auth } = fake();
    const cancel = deps();
    cancel.requestCredential.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'ERR_REQUEST_CANCELED' }));
    expect(await signInWithApple(client, cancel)).toMatchObject({ ok: false, cancelled: true });
    expect((await signInWithApple(client, deps(null))).ok).toBe(false);
    expect(auth.signInWithIdToken).not.toHaveBeenCalled();
  });
});

describe('sign out', () => {
  it('signs out and reports failures generically', async () => {
    expect(await signOut(fake().client)).toEqual({ ok: true });
    const bad = fake({ signOut: vi.fn(async () => ({ error: { message: 'boom internal detail' } })) });
    const r = await signOut(bad.client);
    expect(!r.ok && r.message).not.toContain('internal');
  });
});
