#!/usr/bin/env node
// M2: real-browser test of one-tap amenity, hours and pin corrections on the restroom detail screen against LOCAL MOCKS of the auth and REST backends.
// Builds the actual Expo web export and drives it with Playwright (headless Chromium). Contacts no real service. Writes screenshots to docs/evidence/m2/.
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { deflateSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

const root = new URL('..', import.meta.url).pathname;
const MOCK_PORT = 54613;
const ANON = 'mock-anon-key-not-real';
const SHOTS = join(root, 'docs/evidence/m2');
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
const LOC_ROW = { ...mkRow(LOC, 'Mock Park Restroom'), baby_changing: false };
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
// E2E_CORRECTIONS_REUSE_BUILD=<dir> reuses (and keeps) a previous export for quick local iteration; CI never sets it.
const reuse = process.env.E2E_CORRECTIONS_REUSE_BUILD;
const out = reuse ?? mkdtempSync(join(tmpdir(), 'open-stall-corrections-'));
if (!existsSync(join(out, 'index.html'))) {
  execFileSync('npx', ['expo', 'export', '--clear', '--platform', 'web', '--output-dir', out], {
    cwd: join(root, 'apps/mobile'), stdio: 'inherit',
    env: { ...process.env, EXPO_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${MOCK_PORT}`, EXPO_PUBLIC_SUPABASE_ANON_KEY: ANON, EXPO_PUBLIC_MAP_TILE_URL: `http://127.0.0.1:${MOCK_PORT}/tiles/{z}/{x}/{y}.png`, EXPO_PUBLIC_MAP_ATTRIBUTION: 'QA mock tiles', EXPO_PUBLIC_MAP_TILE_PLACEHOLDER: '1', EXPO_PUBLIC_MAP_SATELLITE_URL: '' },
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

const openDisclosure = async (page, name) => { const b = page.getByRole('button', { name, exact: true }); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click(); };
const detail = async (page, id = LOC) => { await page.goto(`${base}/location/${id}`); await openDisclosure(page, 'More details'); };
const dialog = (page) => page.getByRole('dialog');
const sendBtn = (page) => button(page, 'Send for review');
const lastEdit = () => acct.edits[acct.edits.length - 1];
const focusInDialog = (page) => page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); return !!d && d.contains(document.activeElement); });
const signedIn = async (page, next = `/location/${LOC}`) => { await signIn(page, next); await openDisclosure(page, 'More details'); };
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

try {
  { // signed out: the sheet asks to sign in and returns to this restroom
    const { ctx, page } = await newPage();
    await detail(page);
    check(await button(page, 'Add cold water').count() === 1 && await button(page, 'Correct baby changing').count() === 1, 'detail: an unknown fact offers Add, a known one offers Correct');
    check(await page.getByRole('listitem', { name: 'Cold water: Not reported', exact: true }).count() === 1 && await page.getByRole('listitem', { name: 'Baby changing: No', exact: true }).count() === 1, 'detail: the inventory reads as listed (an unknown is "Not reported", never "No")');
    await button(page, 'Add cold water').click();
    await dialog(page).waitFor({ state: 'visible' });
    check(await text(page, 'Is there cold water?') && await text(page, 'Sign in to continue'), 'signed out: the sheet asks to sign in and shows nothing to send');
    check(await sendBtn(page).count() === 0, 'signed out: there is no Send button');
    await dialog(page).getByRole('button', { name: 'Sign in or create account', exact: true }).click();
    await page.waitForURL(/auth\/sign-in/, { timeout: 8000 }).catch(() => {});
    check(/next=%2Flocation%2F/.test(page.url()) || /next=\/location\//.test(decodeURIComponent(page.url())), 'signed out: sign-in is told to return to this restroom', page.url());
    await fill(page, 'Email', USER.email); await fill(page, 'Password', GOOD_PW); await button(page, 'Sign in').click();
    await openDisclosure(page, 'More details');
    check(new URL(page.url()).pathname === `/location/${LOC}`, 'signed out: after sign-in the restroom is shown again', page.url());
    await ctx.close();
  }
  { // signed in: Yes / No / Not sure, one field, pending only
    const { ctx, page } = await newPage();
    await signedIn(page);
    acct.edits.length = 0;
    const opener = button(page, 'Add cold water');
    await opener.focus(); await page.keyboard.press('Enter');
    await dialog(page).waitFor({ state: 'visible' });
    check(await focusInDialog(page), 'sheet: focus moves into the dialog');
    check(await dialog(page).getByRole('radiogroup', { name: 'Is there cold water?' }).count() === 1 && await dialog(page).getByRole('radio').count() === 3, 'sheet: a labeled Yes / No / Not sure group');
    const heights = await dialog(page).getByRole('radio').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    check(heights.every((h) => h >= 44), 'sheet: choices are at least 44 px tall', JSON.stringify(heights));
    await page.screenshot({ path: join(SHOTS, '390-amenity-sheet.png') });
    // Tab stays inside the dialog
    let inside = true; for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); if (!(await focusInDialog(page))) { inside = false; break; } }
    check(inside, 'sheet: Tab never leaves the dialog');
    await page.keyboard.press('Escape');
    await dialog(page).waitFor({ state: 'detached' });
    check(await page.evaluate(() => (document.activeElement?.getAttribute('aria-label') || '') === 'Add cold water'), 'sheet: Escape closes it and focus returns to the button that opened it');
    // Yes without the attestation
    await opener.click(); await dialog(page).waitFor({ state: 'visible' });
    await page.getByRole('radio', { name: 'Yes', exact: true }).click();
    await sendBtn(page).click();
    check(await alerted(page, /public restroom/) && acct.edits.length === 0, 'sheet: without the public-place attestation nothing is sent');
    await acceptAttestation(page);
    await sendBtn(page).click();
    await text(page, 'Sent for review');
    check(acct.edits.length === 1 && JSON.stringify(lastEdit().p_proposed) === '{"has_cold_water":true}' && lastEdit().p_attested === true && lastEdit().p_note === null && lastEdit().p_location === LOC, 'Yes sends ONLY the chosen field as true, with the attestation and no note', JSON.stringify(lastEdit()));
    check(await text(page, 'won’t change until a person has checked it'), 'success says it is pending review');
    await button(page, 'Done').click();
    await dialog(page).waitFor({ state: 'detached' });
    check(await page.getByRole('listitem', { name: 'Cold water: Not reported', exact: true }).count() === 1 && await text(page, 'Verified Sep 2026') && await page.getByRole('listitem', { name: 'Cold water: Yes', exact: true }).count() === 0, 'the listing is NOT changed by a proposal (no optimistic update, still the same verification)');
    // No on hot water
    await button(page, 'Add hot water').click(); await dialog(page).waitFor({ state: 'visible' });
    await page.getByRole('radio', { name: 'No', exact: true }).click(); await acceptAttestation(page); await sendBtn(page).click(); await text(page, 'Sent for review');
    check(acct.edits.length === 2 && JSON.stringify(lastEdit().p_proposed) === '{"has_hot_water":false}', 'No sends only has_hot_water=false (hot and cold water are separate)', JSON.stringify(lastEdit()));
    await button(page, 'Done').click();
    // Not sure sends nothing
    await button(page, 'Add gender-neutral').click(); await dialog(page).waitFor({ state: 'visible' });
    await page.getByRole('radio', { name: 'Not sure', exact: true }).click(); await acceptAttestation(page); await sendBtn(page).click();
    check(await text(page, 'Nothing was sent') && acct.edits.length === 2, 'Not sure explains that nothing was sent and sends nothing (never false)');
    await page.getByRole('button', { name: 'Cancel and close' }).click(); await dialog(page).waitFor({ state: 'detached' });
    // a known value is corrected, not erased by Not sure
    await button(page, 'Correct wheelchair access').click(); await dialog(page).waitFor({ state: 'visible' });
    check(await text(page, 'Listed now: yes'), 'a known fact shows what is listed now');
    await page.getByRole('radio', { name: 'Not sure', exact: true }).click(); await acceptAttestation(page); await sendBtn(page).click();
    check(await text(page, 'Nothing was sent') && acct.edits.length === 2 && await text(page, 'Wheelchair accessible'), 'Not sure never erases a known value');
    await page.getByRole('radio', { name: 'No', exact: true }).click(); await sendBtn(page).click(); await text(page, 'Sent for review');
    check(JSON.stringify(lastEdit().p_proposed) === '{"wheelchair_accessible":false}', 'correcting a known fact sends only that field');
    await button(page, 'Done').click();
    // fee, purchase and key are their own questions
    for (const [name, q, choice, want] of [['fee', 'Is a separate fee charged to use the restroom?', 'Yes', '{"fee_required":true}'], ['purchase', 'Do you have to buy something to use the restroom?', 'No', '{"purchase_required":false}'], ['key', 'Is a key or access code required to enter the restroom?', 'Yes', '{"key_required":true}']]) {
      const b = page.getByRole('button', { name: new RegExp(`^(Add|Correct) ${name === 'key' ? 'key or code' : name}$`) });
      await b.click(); await dialog(page).waitFor({ state: 'visible' });
      check(await text(page, q) && await text(page, 'Yes means') && await text(page, 'This question is only about') && !/open to the public|free to use|is free|unrestricted/i.test(await dialog(page).innerText()), `${name}: its own precise question (${q}), what Yes means, and no inference about public, open or free access`);
      await page.getByRole('radio', { name: choice, exact: true }).click(); await acceptAttestation(page); await sendBtn(page).click(); await text(page, 'Sent for review');
      check(JSON.stringify(lastEdit().p_proposed) === want, `${name}: sends ${want}`, JSON.stringify(lastEdit()));
      await button(page, 'Done').click();
    }
    // double tap
    const before = acct.edits.length;
    await button(page, 'Add cold water').click(); await dialog(page).waitFor({ state: 'visible' });
    await page.getByRole('radio', { name: 'Yes', exact: true }).click(); await acceptAttestation(page);
    await doubleActivate(page, 'Send for review'); await text(page, 'Sent for review');
    check(acct.edits.length === before + 1, 'double tap sends exactly one proposal', String(acct.edits.length - before));
    await ctx.close();
  }
  { // failures: rate limit, caps, uncertain, no automatic retry
    const { ctx, page } = await newPage();
    await signedIn(page);
    const tryYes = async () => { await button(page, 'Add cold water').click(); await dialog(page).waitFor({ state: 'visible' }); await page.getByRole('radio', { name: 'Yes', exact: true }).click(); if (await page.getByRole('checkbox', { name: /not inside a private home/ }).getAttribute('aria-checked') !== 'true') await acceptAttestation(page); await sendBtn(page).click(); };
    inject = { status: 429, body: { code: '54000', message: 'rate limit' }, times: 1 };
    await tryYes();
    check(await alerted(page, /.+/) && !(await text(page, 'Sent for review')), 'rate limit: an error is shown and nothing is reported as sent');
    check(await sendBtn(page).isEnabled(), 'rate limit: the sheet stays open and can be tried again');
    inject = { status: 400, body: { code: '53400', message: 'too many pending submissions' }, times: 1 };
    await sendBtn(page).click();
    check(await alerted(page, /.+/) && await sendBtn(page).count() === 1, 'pending cap: an error is shown');
    const n0 = acct.edits.length;
    lose = { fn: 'submit_location_edit', times: 1 };
    await sendBtn(page).click();
    check(await alerted(page, /couldn’t confirm whether your suggestion was sent/), 'a lost response is reported as not confirmed, not as success or failure');
    await page.waitForTimeout(800);
    check(acct.edits.length === n0 + 1, 'uncertain outcome: no automatic retry (exactly one write was made)', String(acct.edits.length - n0));
    await page.screenshot({ path: join(SHOTS, '390-amenity-uncertain.png') });
    await page.getByRole('button', { name: 'Cancel and close' }).click();
    await ctx.close();
  }
  { // hours
    const { ctx, page } = await newPage();
    await signedIn(page);
    acct.edits.length = 0;
    await button(page, 'Add hours').click(); await dialog(page).waitFor({ state: 'visible' });
    await fill(page, 'Hours', 'see https://example.com'); await acceptAttestation(page); await sendBtn(page).click();
    check(await alerted(page, /links, email addresses or phone numbers/) && acct.edits.length === 0, 'hours: links are refused with the existing rule and nothing is sent');
    await fill(page, 'Hours', 'Mo-Su 06:00-22:00'); await sendBtn(page).click(); await text(page, 'Sent for review');
    check(acct.edits.length === 1 && JSON.stringify(lastEdit().p_proposed) === '{"opening_hours":"Mo-Su 06:00-22:00"}', 'hours: only opening_hours is sent, trimmed', JSON.stringify(lastEdit()));
    await page.screenshot({ path: join(SHOTS, '390-hours-sent.png') });
    await button(page, 'Done').click();
    check(await text(page, 'Hours not reported'), 'hours: the listing still shows the old value (pending review)');
    await detail(page, LOC2);
    check(await button(page, 'Correct hours').count() === 1 && await text(page, 'Hours: Mo-Su 06:00-22:00'), 'hours: a known value offers Correct');
    await ctx.close();
  }
  { // pin
    const { ctx, page } = await newPage();
    await page.addInitScript(() => { window.__geo = 0; const g = navigator.geolocation; const orig = g.getCurrentPosition.bind(g); g.getCurrentPosition = (...a) => { window.__geo++; return orig(...a); }; });
    await signedIn(page);
    acct.edits.length = 0;
    { const mb = button(page, 'Travel mode and pin'); if ((await mb.getAttribute('aria-expanded')) !== 'true') await mb.click(); } await button(page, 'Pin in the wrong place?').click(); await dialog(page).waitFor({ state: 'visible' });
    await dialog(page).getByRole('region', { name: /Map to correct the pin/ }).waitFor({ state: 'visible' });
    const mapState = async () => { const t0 = Date.now(); let st = null; while (Date.now() - t0 < 8000) { st = await dialog(page).locator('[data-map-status]').first().getAttribute('data-map-status'); if (st === 'placeholder' || st === 'ready') return st; await page.waitForTimeout(100); } return st; };
    const mapSt = await mapState();
    check(mapSt === 'placeholder' && await text(page, 'QA placeholder map') && await dialog(page).getByText('couldn’t load', { exact: false }).count() === 0, 'pin: the sheet map reaches the labeled QA placeholder (tiles load; not a tile error) before any move', String(mapSt));
    check(await page.evaluate(() => window.__geo) === 0, 'pin: the device position is NOT requested just by opening the sheet');
    check(await text(page, 'The pin has not moved yet.'), 'pin: says the pin has not moved');
    await acceptAttestation(page); await sendBtn(page).click();
    check(await alerted(page, /Move the pin/) && acct.edits.length === 0, 'pin: nothing is sent before the pin is moved');
    await button(page, 'Move east').click();
    check(await text(page, 'About 10 m east of the current pin.'), 'pin: describes the move in words');
    await page.getByRole('radio', { name: '50 m', exact: true }).click(); await button(page, 'Move east').click(); await button(page, 'Move north').click();
    check(await text(page, 'northeast'), 'pin: a combined move is described with its direction');
    const heights = await dialog(page).getByRole('button', { name: /^Move (north|south|east|west)$/ }).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    check(heights.length === 4 && heights.every((h) => h >= 44), 'pin: the four move buttons are at least 44 px tall', JSON.stringify(heights));
    check(await dialog(page).locator('path.leaflet-interactive').count() >= 2, 'pin: the map shows the current and the new pin');
    await page.screenshot({ path: join(SHOTS, '390-pin-sheet.png') });
    await sendBtn(page).click(); await text(page, 'Sent for review');
    const p = lastEdit().p_proposed;
    check(acct.edits.length === 1 && Object.keys(p).sort().join() === 'latitude,longitude' && p.latitude > 44.5273 && p.longitude > -109.0565 && Math.abs(p.latitude - 44.5273) < 0.001, 'pin: the latitude/longitude PAIR is proposed together and nothing else', JSON.stringify(lastEdit()));
    check(await page.evaluate(() => window.__geo) === 0, 'pin: choosing a spot by moving it never asks for the device position');
    await button(page, 'Done').click();
    // current position, only when chosen
    { const mb = button(page, 'Travel mode and pin'); if ((await mb.getAttribute('aria-expanded')) !== 'true') await mb.click(); } await button(page, 'Pin in the wrong place?').click(); await dialog(page).waitFor({ state: 'visible' });
    await button(page, 'Use my current position').click();
    await dialog(page).getByText(/of the current pin\./).waitFor({ state: 'visible' }); // the move is described only once the position arrived
    const geoCalls = await page.evaluate(() => window.__geo);
    check(geoCalls >= 1 && geoCalls <= 2, 'pin: the device position is requested only after choosing it', String(geoCalls));
    await acceptAttestation(page); await sendBtn(page).click(); await text(page, 'Sent for review');
    const q = lastEdit().p_proposed;
    check(Math.abs(q.latitude - HERE.latitude) < 1e-5 && Math.abs(q.longitude - HERE.longitude) < 1e-5, 'pin: the proposal is the chosen device position', JSON.stringify(q));
    await button(page, 'Done').click();
    // a large move is flagged but not blocked
    { const mb = button(page, 'Travel mode and pin'); if ((await mb.getAttribute('aria-expanded')) !== 'true') await mb.click(); } await button(page, 'Pin in the wrong place?').click(); await dialog(page).waitFor({ state: 'visible' });
    await page.getByRole('radio', { name: '50 m', exact: true }).click();
    for (let i = 0; i < 11; i++) await button(page, 'Move north').click();
    check(await text(page, 'more than 500 m'), 'pin: a very large move shows a second-look warning');
    await page.getByRole('button', { name: 'Reset the pin' }).click();
    check(await text(page, 'The pin has not moved yet.'), 'pin: Reset puts it back');
    await ctx.close();
  }
  { // phone widths, short screen and large text: the sheet stays usable
    for (const [w, h] of [[390, 844], [320, 568]]) {
      const { ctx, page } = await newPage({ width: w, height: h });
      await signedIn(page);
      await button(page, 'Add cold water').click(); await dialog(page).waitFor({ state: 'visible' });
      const send = await sendBtn(page).boundingBox();
      check(!!send && send.y >= 0 && send.y + send.height <= h && send.width >= 44, `${w}x${h}: the Send button is on screen without scrolling`, JSON.stringify(send));
      check(!(await overflowX(page)), `${w}x${h}: nothing scrolls sideways`);
      await page.screenshot({ path: join(SHOTS, `${w}-amenity-sheet-fit.png`) });
      await scaleText(page, 2); await page.waitForTimeout(400);
      const send2 = await sendBtn(page).boundingBox();
      check(!!send2 && send2.y >= 0 && send2.y + send2.height <= h && !(await overflowX(page)), `${w}x${h} at 200% text: Send is still reachable and nothing scrolls sideways`, JSON.stringify(send2));
      // The title and Cancel scroll with the form (they used to be pinned and took a third of this screen); Send stays pinned, and every control is reachable.
      const choice = dialog(page).getByRole('radio').first();
      await choice.scrollIntoViewIfNeeded();
      const cb = await choice.boundingBox(); const sb = await sendBtn(page).boundingBox();
      check(!!cb && !!sb && cb.y >= 0 && cb.y + cb.height <= sb.y + 1, `${w}x${h} at 200% text: the first Yes/No choice scrolls into view above the pinned Send button`, JSON.stringify({ cb, sb }));
      await dialog(page).getByRole('button', { name: 'Cancel and close' }).scrollIntoViewIfNeeded();
      const xb = await dialog(page).getByRole('button', { name: 'Cancel and close' }).boundingBox();
      check(!!xb && xb.y >= 0 && xb.y + xb.height <= h && xb.height >= 44, `${w}x${h} at 200% text: Cancel is reachable by scrolling back up and is at least 44 px`, JSON.stringify(xb));
      await page.screenshot({ path: join(SHOTS, `${w}-amenity-sheet-text200.png`) });
      await ctx.close();
    }
  }
  check(external.length === 0, 'no request left the test machine', external.slice(0, 3).join(' '));
} finally { await browser.close(); mock.closeAllConnections?.(); mock.close(); app.close(); }
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
