#!/usr/bin/env node
// Real-browser test of the account flows against a LOCAL MOCK of the auth backend (GoTrue) and REST
// API. Drives the actual web app UI (Playwright + headless Chromium): gating, email sign-in/up/reset,
// Google PKCE round trip, persistence, open-redirect safety, and the privacy rule that restroom
// searches never carry the signed-in user's token. Contacts no real service.
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

const root = new URL('..', import.meta.url).pathname;
const MOCK_PORT = 54199;
const MOCK_URL = `http://127.0.0.1:${MOCK_PORT}`;
const ANON = 'mock-anon-key-not-real';
const USER = { id: '11111111-2222-4333-8444-555555555555', email: 'user@test.dev', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const GOOD_PW = 'correct horse battery';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER.id, role: 'authenticated', exp: 4102444800 })}.sig`;
const session = () => ({ access_token: JWT, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'refresh-token-1', user: USER });

function findChrome() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const base = '/opt/pw-browsers';
  if (existsSync(base)) for (const d of readdirSync(base).sort().reverse()) for (const rel of ['chrome-linux/headless_shell', 'chrome-linux/chrome']) if (existsSync(join(base, d, rel))) return join(base, d, rel);
  for (const app of ['Google Chrome', 'Chromium']) for (const home of ['', process.env.HOME ?? '']) { const p = `${home}/Applications/${app}.app/Contents/MacOS/${app}`; if (existsSync(p)) return p; }
  for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) { const r = spawnSync('which', [n], { encoding: 'utf8' }); if (r.status === 0) return r.stdout.trim(); }
  throw new Error('No Chrome/Chromium found (set CHROME_BIN).');
}

// ---------------------------------------------------------------- mock backend
const requests = [];
const pkce = { delay: 0, status: 0 }; // test control for the code exchange: a slow answer and a server failure
const attempts = new Map(); // per email+endpoint counters for the flaky (throttled once, then ok) account
const LOC_ID = '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d5e';
const LOC_ROW = { id: LOC_ID, name: 'Mock Park Restroom', address_line: '1 Park Way', city: 'Cody', region: 'WY', postal_code: '82414', latitude: 44.5263, longitude: -109.0565,
  verification: 'verified', last_verified_at: '2026-10-01T00:00:00Z', opening_hours: null, fee_required: false, key_required: false, purchase_required: false,
  wheelchair_accessible: true, gender_neutral: null, baby_changing: null, has_hot_water: null, has_cold_water: null, access_location: null, average_rating: null,
  rating_count: 0, attribution: null, distance_m: null };
const acct = { favorite: false, review: null, reports: [], submissions: [], submissionAttempts: [], checkins: [], name: null, mode: 'plain', transport: 'walk', deleted: false };
const mock = createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${MOCK_PORT}`);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let body = ''; for await (const c of req) body += c;
  const json = (status, obj, extra = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...cors, ...extra }); res.end(JSON.stringify(obj)); };
  const data = body ? JSON.parse(body) : {};
  requests.push({ method: req.method, path: u.pathname, auth: req.headers.authorization ?? null, body: data });
  if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') {
    return data.email === USER.email && data.password === GOOD_PW ? json(200, session()) : json(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
  }
  if (u.pathname === '/__test/pkce') { pkce.delay = Number(u.searchParams.get('delay') ?? 0); pkce.status = Number(u.searchParams.get('status') ?? 0); return json(200, { ok: true }); }
  if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'pkce' && pkce.delay) await new Promise((r) => setTimeout(r, pkce.delay));
  if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'pkce' && pkce.status) return json(pkce.status, { code: pkce.status, error_code: 'unexpected_failure', msg: 'server exploded for victim@example.com token=SECRET123' });
  if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'pkce') return data.auth_code && data.code_verifier ? json(200, session()) : json(400, { error_code: 'bad_code', msg: 'bad code' });
  if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'refresh_token') return json(200, session());
  // BR-5 mock behaviours (synthetic): the real structured email-limit body, a connection that drops, and a throttle that clears after one request. The hostile text must never be rendered.
  if (u.pathname === '/auth/v1/signup' || u.pathname === '/auth/v1/recover') {
    const THROTTLE = { code: 429, error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded for victim@example.com token=SECRET123 https://evil.example/confirm?token=abc' };
    if (data.email === 'throttle@test.dev') return json(429, THROTTLE);
    if (data.email === 'flaky@test.dev') { const k = `${u.pathname}:${data.email}`; attempts.set(k, (attempts.get(k) ?? 0) + 1); if (attempts.get(k) === 1) return json(429, THROTTLE); }
    if (data.email === 'netfail@test.dev') { req.socket.destroy(); return; }
  }
  if (u.pathname === '/auth/v1/signup') return json(200, { ...USER, id: '99999999-2222-4333-8444-555555555555', email: data.email, confirmation_sent_at: new Date().toISOString() });
  if (u.pathname === '/auth/v1/recover') return json(200, {});
  if (u.pathname === '/auth/v1/logout') { res.writeHead(204, cors); return res.end(); }
  if (u.pathname === '/auth/v1/user') return json(200, USER);
  if (u.pathname === '/auth/v1/authorize') {
    const to = u.searchParams.get('redirect_to');
    if (u.searchParams.get('provider') !== 'google' || !u.searchParams.get('code_challenge') || !to) return json(400, { msg: 'bad authorize request' });
    res.writeHead(302, { location: `${to}?code=abcdEFGH1234abcd`, ...cors }); return res.end();
  }
  if (u.pathname === '/rest/v1/rpc/nearby_locations') return json(200, []);
  if (u.pathname === '/rest/v1/rpc/nearest_verified_location') return json(200, []);
  if (u.pathname.startsWith('/rest/v1/rpc/')) {
    const fn = u.pathname.slice('/rest/v1/rpc/'.length);
    if (fn === 'get_public_location') return json(200, [LOC_ROW]);
    // Everything below is an account function: it needs the signed-in user's token.
    if (req.headers.authorization !== `Bearer ${JWT}`) return json(401, { code: '28000', message: 'not authenticated' });
    if (fn === 'list_my_favorites') return json(200, acct.favorite ? [LOC_ROW] : []);
    if (fn === 'add_favorite') { acct.favorite = true; return json(200, { added: true, count: 1, limit: 5 }); }
    if (fn === 'remove_favorite') { acct.favorite = false; return json(200, null); }
    if (fn === 'get_my_review') return json(200, acct.review);
    if (fn === 'submit_review') {
      if (!(data.p_rating >= 1 && data.p_rating <= 5)) return json(400, { code: '22023', message: 'rating must be 1-5' });
      acct.review = { rating: data.p_rating, mode: data.p_mode, observations: data.p_observations }; return json(200, { rating: data.p_rating });
    }
    if (fn === 'delete_my_review') { acct.review = null; return json(200, null); }
    if (fn === 'submit_report') { acct.reports.push(data); return json(200, null); }
    if (fn === 'submit_location') {
      acct.submissionAttempts.push(data);
      // Real contract: every proposal is stored separately; the response never mentions neighbours.
      acct.submissions.push(data);
      return json(200, { submission_id: `sub-${acct.submissions.length}` });
    }
    if (fn === 'submit_location_edit') { acct.edits = (acct.edits ?? 0) + 1; return json(200, 'sub-2'); }
    if (fn === 'check_in') { acct.checkins.push(data); return json(200, { checkin_id: 'c1' }); }
    if (fn === 'get_my_profile') return json(200, [{ display_name: acct.name, preferred_mode: acct.mode, default_transport: acct.transport, points_balance: 0 }]);
    if (fn === 'update_my_profile') { Object.assign(acct, { name: data.p_display_name, mode: data.p_mode, transport: data.p_transport }); return json(200, []); }
    if (fn === 'delete_my_account') {
      if (data.p_confirm !== 'DELETE') return json(400, { code: '22023', message: 'confirmation required' });
      acct.deleted = true; return json(200, null);
    }
  }
  return json(404, { msg: 'not mocked' });
});
await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));

// ---------------------------------------------------------------- build + serve the web app
const out = mkdtempSync(join(tmpdir(), 'open-stall-auth-'));
execFileSync('npx', ['expo', 'export', '--clear', '--platform', 'web', '--output-dir', out], {
  cwd: join(root, 'apps/mobile'), stdio: 'inherit',
  env: { ...process.env, EXPO_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${MOCK_PORT}`, EXPO_PUBLIC_SUPABASE_ANON_KEY: ANON, EXPO_PUBLIC_MAP_TILE_URL: `http://127.0.0.1:${MOCK_PORT}/tiles/{z}/{x}/{y}.png`, EXPO_PUBLIC_GOOGLE_SIGN_IN: '1' /* this suite's mock IS a Google provider; the default build leaves it off (see e2e-accounts) */ },
});
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
const app = createServer((req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  let f = join(out, p);
  if (!f.startsWith(out) || !existsSync(f) || statSync(f).isDirectory()) f = join(out, 'index.html');
  res.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f));
});
await new Promise((r) => app.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${app.address().port}`;

// ---------------------------------------------------------------- test harness
let failures = 0;
const check = (ok, name, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`); if (!ok) failures++; };
// SDK 58: expo-router commits the browser URL a moment AFTER the screen renders (about one frame), so an assertion that reads the URL right after click() raced it. Read it only once it has stopped changing (bounded; the assertions still compare the final URL).
const urlSettled = async (p, quietMs = 150, maxMs = 4000) => { const t0 = Date.now(); let last = p.url(); let since = Date.now(); while (Date.now() - t0 < maxMs) { await p.waitForTimeout(25); const u = p.url(); if (u !== last) { last = u; since = Date.now(); } else if (Date.now() - since >= quietMs) break; } return p.url(); };
const browser = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox', '--disable-gpu', '--no-proxy-server'] });
const newPage = async () => {
  const ctx = await browser.newContext({ permissions: ['geolocation'], geolocation: { latitude: 44.5263, longitude: -109.0565, accuracy: 10 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  return { ctx, page };
};
const text = async (page, t) => page.getByText(t, { exact: false }).filter({ visible: true }).first().waitFor({ state: 'visible' }).then(() => true, () => false);
const fill = async (page, label, value) => page.getByLabel(label, { exact: true }).fill(value);
const button = (page, name) => page.getByRole('button', { name, exact: true });

const openDisclosure = async (page, name) => { const b = page.getByRole('button', { name, exact: true }); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click(); };
try {
  // 1. Gating + email sign-in
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/favorites`);
    check(await text(page, 'Sign in to save favorite restrooms'), 'signed-out Favorites asks for sign-in');
    await button(page, 'Sign in or create account').click();
    check(await text(page, 'never need one to find a restroom'), 'sign-in screen says discovery needs no account');
    check((await urlSettled(page)).includes('next=%2Ffavorites') || (await urlSettled(page)).includes('next=/favorites'), 'next=/favorites is carried', (await urlSettled(page)));

    await fill(page, 'Email', USER.email); await fill(page, 'Password', 'wrong password!!');
    await button(page, 'Sign in').click();
    check(await text(page, 'Email or password is incorrect.'), 'wrong password shows the generic message');

    await fill(page, 'Password', GOOD_PW); await button(page, 'Sign in').click();
    check(await text(page, 'No favorites yet.'), 'correct password returns to Favorites, now unlocked');

    await page.getByRole('link', { name: 'Account' }).first().click().catch(() => page.goto(`${base}/account`));
    check(await text(page, `Signed in as ${USER.email}`), 'Account shows the signed-in email');
    await page.reload();
    check(await text(page, `Signed in as ${USER.email}`), 'session persists across reload');

    // privacy: a restroom search while signed in carries only the anon key, never the user token
    await page.goto(`${base}/`);
    await button(page, 'Find Nearest Restroom').click();
    await page.waitForTimeout(2500);
    const rpc = requests.filter((r) => r.path === '/rest/v1/rpc/nearby_locations');
    check(rpc.length > 0, 'a nearby search was made while signed in');
    check(rpc.every((r) => r.auth === `Bearer ${ANON}`), 'discovery searches never carry the signed-in user token', JSON.stringify(rpc.map((r) => r.auth)));

    await page.goto(`${base}/account`);
    await button(page, 'Sign out').click();
    check(await text(page, 'Sign in or create account'), 'sign out returns to the signed-out Account screen');
    await page.goto(`${base}/favorites`);
    check(await text(page, 'Sign in to save favorite restrooms'), 'Favorites is gated again after sign out');
    await ctx.close();
  }

  // 2. Sign-up and reset
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/auth/sign-in`);
    await button(page, 'New here? Create an account').click();
    await fill(page, 'Email', 'new.person@test.dev'); await fill(page, 'Password', 'short');
    await button(page, 'Create account').click();
    check(await text(page, 'Use at least 8 characters.'), 'weak password is rejected before any request');
    await fill(page, 'Password', 'Password123'); await button(page, 'Create account').click();
    check(await text(page, 'too common'), 'common password is rejected');
    const before = requests.filter((r) => r.path === '/auth/v1/signup').length;
    await fill(page, 'Password', 'a long passphrase here'); await button(page, 'Create account').click();
    check(await text(page, 'we sent a confirmation link'), 'sign-up asks the user to confirm by email');
    check(requests.filter((r) => r.path === '/auth/v1/signup').length === before + 1, 'exactly one sign-up request was sent');
    await fill(page, 'Email', 'anyone@test.dev'); await button(page, 'Forgot password?').click();
    check(await text(page, 'If that email has an account, we sent a reset link.'), 'reset message does not reveal whether the account exists');
    await ctx.close();
  }

  // 2b. OS-BETA-AUTH-01 (BR-5): email-limit and uncertain-outcome handling, honest wording, manual retry only, expired-link routes
  {
    const SECRETS = ['victim@example.com', 'SECRET123', 'evil.example', 'token=abc'];
    const sent = (path, email) => requests.filter((r) => r.path === path && r.body?.email === email).length;
    const openSignUp = async (page, email, pw = 'a long passphrase here') => { await page.goto(`${base}/auth/sign-in`); await button(page, 'New here? Create an account').click(); await fill(page, 'Email', email); await fill(page, 'Password', pw); };
    const bodyText = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    const noLeak = async (page, msgs) => { const t = await bodyText(page); return SECRETS.every((x) => !t.includes(x)) && msgs.every((m) => SECRETS.every((x) => !m.includes(x))); };

    // sign-up: definitive email throttle
    {
      const { ctx, page } = await newPage(); const msgs = []; page.on('console', (m) => msgs.push(m.text())); page.on('pageerror', (e) => msgs.push(String(e)));
      await openSignUp(page, 'throttle@test.dev');
      await button(page, 'Create account').dblclick(); // same-tick double tap
      check(await text(page, 'We can’t send another email right now.'), 'sign-up: the structured email limit gets the specific explanation');
      const t = await bodyText(page);
      check(t.includes('this attempt did not send one') && /Wait a little while, then tap Try again/.test(t) && /inbox and spam folder/.test(t), 'sign-up: it says nothing was sent by this attempt, gives a manual next step, and points to the inbox', t.slice(0, 400));
      check(!/we sent a confirmation link/i.test(t) && !t.includes('Check your inbox') && !t.includes('Almost done'), 'sign-up: it never claims an email was sent');
      check((await page.getByRole('alert').filter({ hasText: 'We can’t send another email right now.' }).count()) === 1, 'sign-up: the explanation is announced as an alert (one live region)');
      check(await noLeak(page, msgs), 'sign-up: no backend text, address, token or link is rendered or logged', JSON.stringify(msgs.slice(0, 3)));
      check((await page.getByLabel('Email', { exact: true }).inputValue()) === 'throttle@test.dev' && (await page.getByLabel('Password', { exact: true }).inputValue()) === 'a long passphrase here', 'sign-up: the entered email and password are kept');
      check(sent('/auth/v1/signup', 'throttle@test.dev') === 1, 'sign-up: a same-tick double tap sends exactly one request', String(sent('/auth/v1/signup', 'throttle@test.dev')));
      await page.waitForTimeout(3000);
      check(sent('/auth/v1/signup', 'throttle@test.dev') === 1, 'sign-up: nothing is retried automatically (still one request after 3 s)');
      await button(page, 'Try again').dblclick();
      await page.waitForTimeout(600);
      check(sent('/auth/v1/signup', 'throttle@test.dev') === 2, 'sign-up: Try again sends exactly one more request even on a double tap', String(sent('/auth/v1/signup', 'throttle@test.dev')));
      check(await text(page, 'We can’t send another email right now.'), 'sign-up: a repeated throttle is explained again (no loop, no success claim)');
      const before = requests.length; await page.goto(`${base}/`); await page.waitForTimeout(1500);
      check(requests.filter((r) => r.path.startsWith('/auth/')).length === requests.slice(0, before).filter((r) => r.path.startsWith('/auth/')).length, 'sign-up: leaving the screen causes no further auth request');
      await ctx.close();
    }
    // sign-up: throttled once, then the manual retry succeeds
    {
      const { ctx, page } = await newPage();
      await openSignUp(page, 'flaky@test.dev');
      await button(page, 'Create account').click();
      check(await text(page, 'We can’t send another email right now.'), 'flaky: the first attempt is throttled');
      await button(page, 'Try again').click();
      check(await text(page, 'we sent a confirmation link'), 'flaky: the manual retry succeeds and only then says a link was sent');
      check(sent('/auth/v1/signup', 'flaky@test.dev') === 2 && (await page.getByRole('button', { name: 'Try again' }).count()) === 0, 'flaky: exactly two requests and the Try again control is gone');
      await ctx.close();
    }
    // reset: definitive throttle, account-neutral otherwise
    {
      const { ctx, page } = await newPage(); const msgs = []; page.on('console', (m) => msgs.push(m.text()));
      await page.goto(`${base}/auth/sign-in`); await fill(page, 'Email', 'throttle@test.dev');
      await button(page, 'Forgot password?').dblclick();
      check(await text(page, 'We can’t send another email right now.'), 'reset: the structured email limit gets the specific explanation');
      const t = await bodyText(page);
      check(!t.includes('If that email has an account') && !/Check your inbox/.test(t), 'reset: a throttle never shows the account-neutral success wording');
      check(sent('/auth/v1/recover', 'throttle@test.dev') === 1 && await noLeak(page, msgs), 'reset: one request for a double tap and nothing sensitive rendered or logged');
      await button(page, 'Try again').click(); await page.waitForTimeout(500);
      check(sent('/auth/v1/recover', 'throttle@test.dev') === 2, 'reset: Try again sends exactly one more request');
      await ctx.close();
    }
    // uncertain outcome (connection dropped): separate from a throttle, no claim either way
    for (const [label, doIt] of [['sign-up', async (page) => { await openSignUp(page, 'netfail@test.dev'); await button(page, 'Create account').click(); }], ['reset', async (page) => { await page.goto(`${base}/auth/sign-in`); await fill(page, 'Email', 'netfail@test.dev'); await button(page, 'Forgot password?').click(); }]]) {
      const { ctx, page } = await newPage(); const msgs = []; page.on('console', (m) => msgs.push(m.text()));
      await doIt(page);
      check(await text(page, 'Could not reach the server'), `${label}: a dropped connection is reported as unreachable, not as a throttle`);
      const t = await bodyText(page);
      check(t.includes('We can’t tell whether the email was sent') && !t.includes('We can’t send another email right now.'), `${label}: it says the outcome is unknown and does not claim a send or a throttle`, t.slice(0, 400));
      check(!/we sent a confirmation link|If that email has an account/i.test(t) && !t.includes('Check your inbox') && !t.includes('Almost done'), `${label}: no success wording is shown after an unknown outcome`);
      check((await page.getByRole('button', { name: 'Try again' }).count()) === 1, `${label}: a manual Try again is offered`);
      await ctx.close();
    }
    // reflow, target size and keyboard at 320 and 390 px with the warning showing
    for (const [w, h] of [[320, 568], [390, 844]]) {
      const { ctx, page } = await newPage(); await page.setViewportSize({ width: w, height: h });
      await openSignUp(page, 'throttle@test.dev'); await button(page, 'Create account').click();
      await text(page, 'We can’t send another email right now.');
      const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      check(m.sw <= m.cw, `${w}px: the throttle warning view has no sideways scroll`, JSON.stringify(m));
      const box = await button(page, 'Try again').boundingBox();
      check(box && box.height >= 44 && box.width >= 44, `${w}px: Try again is at least 44 px`, JSON.stringify(box));
      await page.keyboard.press('Tab'); let reached = false;
      for (let i = 0; i < 20 && !reached; i++) { reached = await page.evaluate(() => (document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '').trim().startsWith('Try again')); if (!reached) await page.keyboard.press('Tab'); }
      check(reached, `${w}px: Try again is reachable with the keyboard`);
      await ctx.close();
    }
    // invalid / expired / used links
    {
      const { ctx, page } = await newPage(); const msgs = []; page.on('console', (m) => msgs.push(m.text()));
      const authBefore = requests.filter((r) => r.path.startsWith('/auth/')).length;
      await page.goto(`${base}/auth/callback?error=access_denied&error_code=otp_expired&error_description=${encodeURIComponent('Email link is invalid or has expired victim@example.com')}`);
      check(await text(page, 'That link has expired or is no longer valid'), 'callback: a link with structured expiry evidence says so');
      const t = await bodyText(page);
      check(/Go back to sign in\. If you were resetting your password, enter your email there and tap Forgot password\? for a new reset link\./.test(t) && !/confirmation|resend/i.test(t), 'callback: Back to sign in always, and Forgot password? only as conditional recovery guidance (not a confirmation resend)', t.slice(0, 400));
      check(await noLeak(page, msgs) && !t.includes('invalid or has expired'), 'callback: the backend description is never rendered or logged');
      await page.waitForTimeout(2500);
      check(requests.filter((r) => r.path.startsWith('/auth/')).length === authBefore, 'callback: no code exchange, retry or other auth request is made for an error link');
      await button(page, 'Back to sign in').click();
      check(await text(page, 'never need one to find a restroom'), 'callback: Back to sign in returns to the sign-in screen (no loop)');
      await fill(page, 'Email', 'anyone@test.dev'); await button(page, 'Forgot password?').click();
      check(await text(page, 'If that email has an account, we sent a reset link.'), 'callback: from there a new reset link can be requested');
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage();
      await page.goto(`${base}/auth/callback?error=access_denied`);
      check(await text(page, 'Sign-in was cancelled or failed') && !(await text(page, 'expired or is no longer valid')), 'callback: a plain denial keeps the generic wording');
      await ctx.close();
    }
    {
      // a code with no sign-in attempt behind it: the web client cannot exchange it, and the screen reports ONLY that sign-in could not be completed after the existing timeout
      const { ctx, page } = await newPage();
      await page.goto(`${base}/auth/callback?code=abcdEFGH1234abcd`);
      page.setDefaultTimeout(20000);
      check(await text(page, 'We couldn’t finish signing you in'), 'callback: with no structured evidence a timeout says only that sign-in could not be completed');
      const t = await bodyText(page);
      check(!/already used|was used|has expired or was/i.test(t) && /may have expired/.test(t) && /Try opening the link again, or go back to sign in/.test(t) && /If you were resetting your password/.test(t), 'callback: it neither claims the link expired or was used nor sends confirmation links to password recovery', t.slice(0, 400));
      const n1 = requests.filter((r) => r.path.startsWith('/auth/')).length; await page.waitForTimeout(3000);
      check(requests.filter((r) => r.path.startsWith('/auth/')).length === n1, 'callback: no automatic retry or loop after the failure');
      await button(page, 'Back to sign in').click();
      check(await text(page, 'never need one to find a restroom'), 'callback: Back to sign in works after the failure');
      await ctx.close();
    }
    {
      // a server failure on the exchange (503) is not an expiry either
      await fetch(`${MOCK_URL}/__test/pkce?status=503`);
      const { ctx, page } = await newPage(); const msgs = []; page.on('console', (m) => msgs.push(m.text()));
      page.setDefaultTimeout(25000);
      await page.goto(`${base}/auth/sign-in`);
      await button(page, 'Continue with Google').click();
      check(await text(page, 'We couldn’t finish signing you in'), 'callback: a 503 on the exchange is reported as incomplete, not as an expired or used link');
      const t = await bodyText(page);
      check(!/already used|expired or is no longer valid|couldn’t be used/.test(t) && await noLeak(page, msgs), 'callback: no expiry or use claim and nothing from the failure is rendered or logged', t.slice(0, 300));
      const n1 = requests.filter((r) => r.path === '/auth/v1/token').length; await page.waitForTimeout(3000);
      check(requests.filter((r) => r.path === '/auth/v1/token').length === n1, 'callback: the failed exchange is not retried');
      await ctx.close();
      await fetch(`${MOCK_URL}/__test/pkce`);
    }
    {
      // a slow exchange that eventually SUCCEEDS: the screen may say it could not finish at the timeout, but the valid session is not discarded
      await fetch(`${MOCK_URL}/__test/pkce?delay=12500`);
      const { ctx, page } = await newPage();
      page.setDefaultTimeout(30000);
      await page.goto(`${base}/auth/sign-in`);
      await button(page, 'Continue with Google').click();
      check(await text(page, 'We couldn’t finish signing you in'), 'callback: a slow exchange first shows the honest could-not-finish message at the timeout');
      await page.waitForFunction(() => !location.pathname.includes('/auth/callback'), null, { timeout: 30000 }).catch(() => {});
      await page.goto(`${base}/account`);
      check(await text(page, `Signed in as ${USER.email}`), 'callback: when the slow exchange then succeeds the session is kept and the user is signed in');
      await ctx.close();
      await fetch(`${MOCK_URL}/__test/pkce`);
    }
  }

  // 3. Google PKCE round trip (mock provider), and open-redirect safety
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/auth/sign-in?next=${encodeURIComponent('//evil.example.com')}`);
    await button(page, 'Continue with Google').click();
    await page.waitForURL((u) => !u.href.includes('/auth/callback') && u.origin === base, { timeout: 20000 }).catch(() => {});
    await page.goto(`${base}/account`);
    check(await text(page, `Signed in as ${USER.email}`), 'Google sign-in completes the PKCE round trip and signs in');
    check(new URL((await urlSettled(page))).origin === base, 'a hostile next parameter never leaves the app', (await urlSettled(page)));
    await ctx.close();
  }

  // 3b. Account features against the stateful mock (favorites, rating, check-in, report, submission, settings, deletion)
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/location/${LOC_ID}`);
    check(await text(page, 'Mock Park Restroom'), 'restroom detail loads signed out');
    await openDisclosure(page, 'Save, rate or report');
    check(await text(page, 'Sign in to save this restroom'), 'signed-out detail offers sign-in for actions, not a wall (under Save, rate or report)');
    check(!(await button(page, 'Save to favorites').count()), 'no account actions are offered signed out');
    await page.goto(`${base}/auth/sign-in?next=%2Flocation%2F${LOC_ID}`);
    await fill(page, 'Email', USER.email); await fill(page, 'Password', GOOD_PW); await button(page, 'Sign in').click();
    await openDisclosure(page, 'Save, rate or report');
    check(await text(page, 'Save to favorites'), 'signing in returns to the restroom with actions unlocked');

    await button(page, 'Save to favorites').click();
    check(await text(page, 'Saved to favorites.') && acct.favorite, 'favorite saved');
    check(await text(page, 'Remove from favorites'), 'button flips to remove');
    const favReq = requests.filter((r) => r.path.endsWith('/list_my_favorites'));
    check(favReq.length > 0 && favReq.every((r) => r.body.p_lat === null && r.body.p_lng === null), 'favorites requests never carry coordinates');

    await page.getByRole('radio', { name: '4 stars', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Clean', exact: true }).click();
    await button(page, 'Save rating').click();
    check(await text(page, 'Your rating was saved.') && acct.review?.rating === 4 && acct.review.observations.join() === 'clean', 'rating with observation saved');
    await button(page, 'Remove my rating').click();
    check(await text(page, 'Your rating was removed.') && acct.review === null, 'rating removed');
    await button(page, 'Save rating').click();
    check(await text(page, 'Choose a rating from 1 to 5.'), 'rating is validated before any request');

    await button(page, 'Check in').click();
    check(await text(page, 'Checked in.') && acct.checkins.length === 1, 'check-in succeeds when location is granted');

    await button(page, 'Report a problem').click();
    await button(page, 'Send report').click();
    check(await text(page, 'Choose what’s wrong.'), 'report needs an issue');
    await page.getByRole('radio', { name: 'It’s closed or gone', exact: true }).click();
    await fill(page, 'Add a note (optional)', 'see http://spam.example');
    await button(page, 'Send report').click();
    check(await text(page, 'links, email addresses or phone numbers'), 'links in report notes are rejected client-side');
    await fill(page, 'Add a note (optional)', 'Locked at 3pm');
    await button(page, 'Send report').click();
    check(await text(page, 'Thanks. A person will take a look.') && acct.reports.length === 1 && acct.reports[0].p_issue === 'closed', 'report sent');

    await page.goto(`${base}/contribute`);
    check(await text(page, 'Stand at the restroom to add it'), 'new-restroom screen explains it is added where you stand');
    check(!(await text(page, 'Choose the location on the map')), 'no arbitrary map-pin language remains');
    check(await page.getByLabel(/latitude|longitude/i).count() === 0, 'there are no coordinate inputs for new restrooms');
    // strict location rule: no permission -> refused locally, nothing sent
    await fill(page, 'Name of the place', 'Library restroom');
    await page.getByRole('checkbox', { name: /not inside a private home/ }).click();
    await page.evaluate(() => {
      Object.defineProperty(navigator.geolocation, 'getCurrentPosition', { configurable: true, value: (_ok, fail) => fail({ code: 1, message: 'User denied Geolocation', PERMISSION_DENIED: 1 }) });
      Object.defineProperty(navigator.permissions, 'query', { configurable: true, value: async () => ({ state: 'denied', addEventListener() {}, removeEventListener() {} }) });
    });
    await button(page, 'Add restroom at my current location').click();
    check(await text(page, 'Location access is off') || await text(page, 'couldn’t get your location'), 'without location access a new restroom is refused');
    check(acct.submissionAttempts.length === 0, 'no request is made without a location fix');

    // permission back but a poor fix (500 m) -> refused locally
    await page.evaluate(() => { delete navigator.geolocation.getCurrentPosition; delete navigator.permissions.query; });
    await ctx.setGeolocation({ latitude: 44.5263, longitude: -109.0565, accuracy: 500 });
    await button(page, 'Add restroom at my current location').click();
    check(await text(page, 'isn’t accurate enough'), 'an inaccurate location fix is refused');
    check(acct.submissionAttempts.length === 0, 'no request is made with an inaccurate fix');

    // required fields: name and the public-place attestation
    await ctx.setGeolocation({ latitude: 44.52631, longitude: -109.05651, accuracy: 10 });
    await fill(page, 'Name of the place', '');
    await page.getByRole('checkbox', { name: /not inside a private home/ }).click();
    await button(page, 'Add restroom at my current location').click();
    check(await text(page, 'Enter the name.') && await text(page, 'Confirm this is a public restroom'), 'new restroom needs a name and the attestation');
    check(acct.submissionAttempts.length === 0, 'nothing is sent without a name and attestation');
    await page.getByRole('checkbox', { name: /not inside a private home/ }).click();

    // private residence wording is still blocked (with a good fix)
    await fill(page, 'Name of the place', 'My house bathroom');
    await button(page, 'Add restroom at my current location').click();
    check(await text(page, 'Private homes can’t be added'), 'private residences are blocked');
    check(acct.submissionAttempts.length === 0, 'blocked submission never reached the server');

    // valid: device position goes as separate arguments, never inside the free-form payload
    await fill(page, 'Name of the place', 'Library restroom');
    await button(page, 'Add restroom at my current location').click();
    check(await text(page, 'sent for review') && acct.submissions.length === 1, 'valid current-location submission is sent for review', (await page.locator('body').innerText()).slice(0, 2000).replace(/\n/g, ' | '));
    const sub = acct.submissions[0];
    check(sub.p_attested === true && Math.abs(sub.p_lat - 44.52631) < 1e-6 && Math.abs(sub.p_lng + 109.05651) < 1e-6 && sub.p_accuracy_m > 0 && sub.p_accuracy_m <= 50,
      'submission carries the device fix and accuracy', JSON.stringify(sub));
    check(!('latitude' in sub.p_proposed) && !('longitude' in sub.p_proposed), 'payload contains no free-form coordinates');

    // a nearby/similar place is just another proposal: sent for review, no merge or rejection message
    await page.goto(`${base}/contribute`);
    await fill(page, 'Name of the place', 'Shared place');
    await page.getByRole('checkbox', { name: /not inside a private home/ }).click();
    await button(page, 'Add restroom at my current location').click();
    check(await text(page, 'sent for review') && acct.submissions.length === 2, 'a second nearby proposal is sent for review as its own item', (await page.locator('body').innerText()).slice(0, 600).replace(/\n/g, ' | '));
    check(!(await text(page, 'added your report')) && !(await text(page, 'already on the map')), 'no merge or duplicate wording is shown to the contributor');

    // corrections to existing restrooms need no location
    await page.goto(`${base}/contribute?id=${LOC_ID}&name=Mock%20Park%20Restroom`);
    await page.getByRole('radio', { name: 'Yes', exact: true }).first().click();
    await page.getByRole('checkbox', { name: /not inside a private home/ }).click();
    await page.evaluate(() => {
      Object.defineProperty(navigator.geolocation, 'getCurrentPosition', { configurable: true, value: (_ok, fail) => fail({ code: 1, message: 'User denied Geolocation', PERMISSION_DENIED: 1 }) });
      Object.defineProperty(navigator.permissions, 'query', { configurable: true, value: async () => ({ state: 'denied', addEventListener() {}, removeEventListener() {} }) });
    });
    await button(page, 'Send suggestion').click();
    check(await text(page, 'sent for review'), 'a correction can be sent without sharing location');
    await page.evaluate(() => { delete navigator.geolocation.getCurrentPosition; delete navigator.permissions.query; });

    await page.goto(`${base}/settings`);
    await page.getByRole('radio', { name: 'Risqué', exact: true }).click();
    await page.getByRole('radio', { name: 'Bike', exact: true }).click();
    await fill(page, 'Display name (optional)', 'Trail Walker');
    await button(page, 'Save display name').click();
    check(await text(page, 'Saved.') && acct.mode === 'risque' && acct.transport === 'bike' && acct.name === 'Trail Walker', 'preferences and display name sync to the account');
    await fill(page, 'Display name (optional)', 'Admin Joe');
    await button(page, 'Save display name').click();
    check(await text(page, 'That name isn’t allowed'), 'reserved display names are rejected');

    await page.goto(`${base}/account`);
    await button(page, 'Delete my account…').click();
    check(await button(page, 'Permanently delete my account').isDisabled(), 'delete stays disabled until DELETE is typed');
    await fill(page, 'Type DELETE to confirm', 'delete');
    check(await button(page, 'Permanently delete my account').isDisabled(), 'lowercase is not enough');
    await fill(page, 'Type DELETE to confirm', 'DELETE');
    await button(page, 'Permanently delete my account').click();
    check(await text(page, 'Sign in or create account') && acct.deleted, 'account deleted and signed out');
    await ctx.close();
  }

  // 4. Discovery works with no account at all
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/`);
    await button(page, 'Find Nearest Restroom').click();
    check(await text(page, 'No restrooms within 1 mi yet') || await text(page, 'Looking for restrooms'), 'finding restrooms works signed out');
    check(!(await page.getByText('Sign in to save favorite restrooms').count()), 'no sign-in wall on discovery');
    await ctx.close();
  }
} finally {
  await browser.close();
  mock.close(); app.close();
  rmSync(out, { recursive: true, force: true });
}
if (failures) { console.error(`\n${failures} check(s) failed.`); process.exit(1); }
console.log('\nAuth UI e2e passed.');
