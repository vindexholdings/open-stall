#!/usr/bin/env node
// OS-UX-DETAIL-01: real-browser test of the compact restroom detail (summary, inline ? corrections, one Check In, disclosures) against LOCAL MOCKS of the
// auth and REST backends. UX_PHASE=before captures ONLY same-content screenshots and measurements (it works on the pre-change source); the default runs everything.
// Builds the actual Expo web export and drives it with Playwright (headless Chromium). Contacts no real service. Writes screenshots to docs/evidence/ux-detail-01/.
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { deflateSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

const root = new URL('..', import.meta.url).pathname;
const MOCK_PORT = 54813;
const ANON = 'mock-anon-key-not-real';
const SHOTS = join(root, 'docs/evidence/ux-detail-01');
const HERE = { latitude: 44.5263, longitude: -109.0565, accuracy: 10 };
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
const LOC = '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d21';
const mkRow = (id, name) => ({ id, name, address_line: '1 Park Way', city: 'Cody', region: 'WY', postal_code: null, latitude: 44.5273, longitude: -109.0565, verification: 'verified',
  last_verified_at: '2026-09-01T00:00:00Z', opening_hours: null, fee_required: null, key_required: false, purchase_required: false, wheelchair_accessible: true, gender_neutral: null,
  baby_changing: null, has_hot_water: null, has_cold_water: null, access_location: null, average_rating: null, rating_count: 0, attribution: null, distance_m: null });
const LOC_ROW = { ...mkRow(LOC, 'Mock Park Restroom'), opening_hours: 'Mo-Su 06:00-22:00', fee_required: true, gender_neutral: true, baby_changing: true, has_hot_water: false, has_cold_water: null, access_location: 'Behind the pavilion', attribution: '© Test Contributors' };
const LOC2 = '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d22';
const LOC2_ROW = { ...mkRow(LOC2, 'Mock Hours Restroom'), opening_hours: 'Mo-Su 06:00-22:00', has_cold_water: true };
const acct = { favorites: [], submissions: [], edits: [], mode: 'plain', transport: 'walk', name: null, profileWrites: 0, deleted: false, deleteCalls: 0, signups: 0, logins: 0, resets: 0 };
let inject = null; // { status, body, times } consumed by write functions and favorites listing
let netFail = false; // destroys the socket on sign-in token requests
let delay = 0;
let lose = null; // { fn, times }: the mutation IS recorded, but the response is lost (socket destroyed)
let logoutFail = false;
const requests = [];

// A flat 256x256 PNG built with zlib only (the same pattern as scripts/e2e-maps.mjs and the QA mock server), served for every tile request.
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
const flatPng = (w, h, rgb) => { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3); } return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); };
const TILE = flatPng(256, 256, [221, 224, 229]);
let tiles = 'ok'; // ok | fail : an explicit injected mode, so a failing tile server is never passed off as the happy path
const WRITES = ['add_favorite', 'remove_favorite', 'submit_location', 'submit_location_edit', 'update_my_profile', 'delete_my_account', 'list_my_favorites'];
const mock = createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${MOCK_PORT}`);
  const cors = { connection: 'close', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let body = ''; for await (const c of req) body += c;
  const data = body ? JSON.parse(body) : {};
  const json = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(obj)); };
  requests.push({ path: u.pathname, auth: req.headers.authorization ?? null, body: data });
  if (/^\/tiles\/\d+\/\d+\/\d+\.png$/.test(u.pathname)) {
    if (tiles === 'fail') { res.writeHead(500, cors); return res.end(); }
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', ...cors }); return res.end(TILE);
  }
  if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') {
    if (netFail) return req.socket.destroy();
    if (delay) await new Promise((r) => setTimeout(r, delay));
    acct.logins++;
    return data.email === USER.email && data.password === GOOD_PW ? json(200, session()) : json(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
  }
  if (u.pathname === '/auth/v1/token') return json(200, session());
  if (u.pathname === '/auth/v1/signup') { acct.signups++; return json(200, { ...USER, id: '99999999-2222-4333-8444-555555555555', email: data.email, confirmation_sent_at: new Date().toISOString() }); }
  if (u.pathname === '/auth/v1/recover') { acct.resets++; return json(200, {}); }
  if (u.pathname === '/auth/v1/user') return json(200, USER);
  if (u.pathname === '/auth/v1/logout') { if (logoutFail) return json(500, { msg: 'logout failed' }); res.writeHead(204, cors); return res.end(); }
  if (u.pathname === '/rest/v1/rpc/nearby_locations' || u.pathname === '/rest/v1/rpc/nearest_verified_location') return json(200, []);
  if (u.pathname.startsWith('/rest/v1/rpc/')) {
    const fn = u.pathname.slice('/rest/v1/rpc/'.length);
    if (fn === 'get_public_location') return json(200, data.p_id === LOC ? [LOC_ROW] : data.p_id === LOC2 ? [LOC2_ROW] : []);
    if (req.headers.authorization !== `Bearer ${JWT}`) return json(401, { code: '28000', message: 'not authenticated' });
    if (delay) await new Promise((r) => setTimeout(r, delay));
    if (WRITES.includes(fn) && inject && inject.times > 0) { inject.times--; return json(inject.status, inject.body); }
    const lost = lose && lose.fn === fn && lose.times > 0 && (lose.times--, true);
    const reply = lost ? () => req.socket.destroy() : json;
    if (fn === 'list_my_favorites') return reply(200, acct.favorites);
    if (fn === 'add_favorite') { acct.favorites.push(LOC_ROW); return reply(200, { added: true, count: acct.favorites.length, limit: 5 }); }
    if (fn === 'remove_favorite') { acct.favorites = []; return reply(200, null); }
    if (fn === 'get_my_review') return reply(200, null);
    if (fn === 'submit_location') { acct.submissions.push(data); return reply(200, { submission_id: `sub-${acct.submissions.length}` }); }
    if (fn === 'submit_location_edit') { acct.edits.push(data); return reply(200, 'sub-edit'); }
    if (fn === 'get_my_profile') return reply(200, [{ display_name: acct.name, preferred_mode: acct.mode, default_transport: acct.transport, points_balance: 0 }]);
    if (fn === 'update_my_profile') {
      if (/admin/i.test(data.p_display_name ?? '')) return reply(400, { code: '22023', message: 'reserved name' });
      acct.profileWrites++; Object.assign(acct, { name: data.p_display_name, mode: data.p_mode, transport: data.p_transport }); return reply(200, []);
    }
    if (fn === 'delete_my_account') { acct.deleteCalls++; acct.deleted = true; return reply(200, null); }
  }
  return json(404, { msg: 'not mocked' });
});
await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));

// ---------------------------------------------------------------- build + serve the web app
// E2E_UXDETAIL_REUSE_BUILD=<dir> reuses (and keeps) a previous export for quick local iteration; CI never sets it.
const reuse = process.env.E2E_UXDETAIL_REUSE_BUILD;
const out = reuse ?? mkdtempSync(join(tmpdir(), 'open-stall-uxdetail-'));
if (!existsSync(join(out, 'index.html'))) {
  execFileSync('npx', ['expo', 'export', '--clear', '--platform', 'web', '--output-dir', out], {
    cwd: join(root, 'apps/mobile'), stdio: 'inherit',
    env: { ...process.env, EXPO_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${MOCK_PORT}`, EXPO_PUBLIC_SUPABASE_ANON_KEY: ANON, EXPO_PUBLIC_MAP_TILE_URL: `http://127.0.0.1:${MOCK_PORT}/tiles/{z}/{x}/{y}.png`, EXPO_PUBLIC_MAP_ATTRIBUTION: 'QA mock tiles', EXPO_PUBLIC_MAP_TILE_PLACEHOLDER: '1' },
  });
}
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.ttf': 'font/ttf' };
const app = createServer((req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  let f = join(out, p);
  if (!f.startsWith(out) || !existsSync(f) || statSync(f).isDirectory()) f = join(out, 'index.html');
  res.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f));
});
await new Promise((r) => app.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${app.address().port}`;
mkdirSync(SHOTS, { recursive: true });

// ---------------------------------------------------------------- harness
let failures = 0;
let passed = 0;
const external = [];
const check = (ok, name, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`); if (ok) passed++; else failures++; };
const browser = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox', '--disable-gpu', '--no-proxy-server'] });
const newPage = async ({ width = 390, height = 844, geolocation = HERE } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height }, ...(geolocation ? { permissions: ['geolocation'], geolocation } : {}) });
  await ctx.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.protocol === 'data:') return route.continue();
    external.push(url.href);
    return route.abort();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  return { ctx, page };
};
const text = (page, t) => page.getByText(t, { exact: false }).filter({ visible: true }).first().waitFor({ state: 'visible' }).then(() => true, () => false);
const button = (page, name) => page.getByRole('button', { name, exact: true });
const fill = (page, label, value) => page.getByLabel(label, { exact: true }).fill(value);
const alerted = (page, re) => page.getByRole('alert').filter({ hasText: re }).first().waitFor({ state: 'visible' }).then(() => true, () => false);
/** Activates a button twice within one JS task, before React can re-render it as disabled. */
const doubleActivate = (page, name) => page.evaluate((n) => {
  const b = [...document.querySelectorAll('[role="button"]')].find((e) => (e.getAttribute('aria-label') || e.textContent || '').trim() === n);
  if (!b) throw new Error(`no button ${n}`);
  b.click(); b.click();
}, name);
async function signIn(page, next = '/account') {
  await page.goto(`${base}/auth/sign-in?next=${encodeURIComponent(next)}`);
  await fill(page, 'Email', USER.email); await fill(page, 'Password', GOOD_PW);
  await button(page, 'Sign in').click();
}
const acceptAttestation = (page) => page.getByRole('checkbox', { name: /not inside a private home/ }).click();

const scaleText = (page, k) => page.evaluate((f) => {
  for (const el of document.querySelectorAll('body *')) {
    const c = getComputedStyle(el);
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) { el.style.fontSize = `${parseFloat(c.fontSize) * f}px`; if (c.lineHeight !== 'normal') el.style.lineHeight = `${parseFloat(c.lineHeight) * f}px`; }
  }
}, k);

const detail = async (page, id = LOC) => { await page.goto(`${base}/location/${id}`); await page.getByRole('heading', { name: 'Mock Park Restroom' }).first().waitFor({ state: 'visible' }); };
const dialog = (page) => page.getByRole('dialog');
const sendBtn = (page) => button(page, 'Send for review');
const lastEdit = () => acct.edits[acct.edits.length - 1];
const focusInDialog = (page) => page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); return !!d && d.contains(document.activeElement); });
const signedIn = async (page, next = `/location/${LOC}`) => { await signIn(page, next); await page.getByRole('heading', { name: 'Mock Park Restroom' }).first().waitFor({ state: 'visible' }); };
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);


const PHASE = process.env.UX_PHASE === 'before' ? 'before' : 'after';
const metrics = {};
/** Same-content measurements of the detail screen: how much scrolling it takes and what is on the first screen. */
const measure = (page, h) => page.evaluate((vh) => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= vh; };
  const find = (re) => [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && re.test((e.innerText || e.getAttribute('aria-label') || '').trim()));
  const onFirstScreen = (re) => find(re).some(vis);
  const interactive = [...document.querySelectorAll('button, [role="button"], a, [role="link"], input, [role="checkbox"], [role="radio"]')].filter(vis).length;
  const scrollH = Math.max(...[...document.querySelectorAll('*')].map((e) => e.scrollHeight));
  return {
    scrollHeight: scrollH,
    screens: Math.round((scrollH / vh) * 10) / 10,
    interactiveOnFirstScreen: interactive,
    facts: { hours: onFirstScreen(/Mo-Su 06:00-22:00/), wheelchair: onFirstScreen(/Wheelchair accessible/), babyChanging: onFirstScreen(/Baby changing available/), noKey: onFirstScreen(/No key needed/), fee: onFirstScreen(/Fee to use/), distance: onFirstScreen(/straight-line/), verification: onFirstScreen(/Verified/) },
    actions: { checkIn: onFirstScreen(/^(Check in|I.m here: check in)$/i), navigate: onFirstScreen(/Navigate in/) },
  };
}, h);

try {
  { // before/after captures at the three review sizes (signed out: the same content both times)
    for (const [w, h, tag, scale] of [[390, 844, '390', 1], [320, 568, '320', 1], [390, 844, '390-text200', 2], [320, 568, '320-text200', 2]]) {
      const { ctx, page } = await newPage({ width: w, height: h });
      await detail(page);
      if (scale !== 1) { await scaleText(page, scale); await page.waitForTimeout(400); }
      metrics[tag] = await measure(page, h);
      await page.screenshot({ path: join(SHOTS, `${PHASE}-${tag}.png`) });
      await page.screenshot({ path: join(SHOTS, `${PHASE}-${tag}-full.png`), fullPage: true });
      console.log(`METRIC ${PHASE} ${tag} ${JSON.stringify(metrics[tag])}`);
      await ctx.close();
    }
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(SHOTS, `metrics-${PHASE}.json`), JSON.stringify(metrics, null, 2));
  }
  if (PHASE === 'before') { console.log('before-phase captures written; no behavior checks run'); await browser.close(); mock.closeAllConnections?.(); mock.close(); app.close(); process.exit(0); }
  check(external.length === 0, 'no request left the test machine', external.slice(0, 3).join(' '));
} finally { await browser.close(); mock.closeAllConnections?.(); mock.close(); app.close(); }
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
