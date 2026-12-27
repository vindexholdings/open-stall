#!/usr/bin/env node
// OS-UX-DETAIL-01: real-browser test of the compact restroom detail (summary, inline ? corrections, one Check In, disclosures) against LOCAL MOCKS of the
// auth and REST backends. UX_PHASE=before captures ONLY same-content screenshots and measurements (it works on the pre-change source); the default runs everything.
// Builds the actual Expo web export and drives it with Playwright (headless Chromium). Contacts no real service. Writes screenshots to docs/evidence/ux-detail-01/.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { deflateSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';
import { browserEnv, exportEnv, makeTempHome } from './ux-detail-env.mjs';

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

// Approved fixed executable locations or an explicitly supplied CHROME_BIN only: no PATH lookup subprocess and nothing under the caller's HOME.
function findChrome() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const base = '/opt/pw-browsers';
  if (existsSync(base)) for (const d of readdirSync(base).sort().reverse()) for (const rel of ['chrome-linux/headless_shell', 'chrome-linux/chrome']) if (existsSync(join(base, d, rel))) return join(base, d, rel);
  for (const p of ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']) if (existsSync(p)) return p;
  throw new Error('No Chrome/Chromium found at an approved location (set CHROME_BIN to an approved path).');
}
const HOME_DIR = makeTempHome(); // disposable HOME for the export and browser children

// ---------------------------------------------------------------- mock backend
const LOC = '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d21';
const mkRow = (id, name) => ({ id, name, address_line: '1 Park Way', city: 'Cody', region: 'WY', postal_code: null, latitude: 44.5273, longitude: -109.0565, verification: 'verified',
  last_verified_at: '2026-09-01T00:00:00Z', opening_hours: null, fee_required: null, key_required: false, purchase_required: false, wheelchair_accessible: true, gender_neutral: null,
  baby_changing: null, has_hot_water: null, has_cold_water: null, access_location: null, average_rating: null, rating_count: 0, attribution: null, distance_m: null });
const LOC_ROW = { ...mkRow(LOC, 'Mock Park Restroom'), opening_hours: 'Mo-Su 06:00-22:00', fee_required: true, gender_neutral: true, baby_changing: true, has_hot_water: false, has_cold_water: null, access_location: 'Behind the pavilion', attribution: '© Test Contributors' };
const LOC2 = '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d22';
const LOC2_ROW = { ...mkRow(LOC2, 'Mock Hours Restroom'), opening_hours: 'Mo-Su 06:00-22:00', has_cold_water: true };
const acct = { checkins: 0, favorites: [], submissions: [], edits: [], mode: 'plain', transport: 'walk', name: null, profileWrites: 0, deleted: false, deleteCalls: 0, signups: 0, logins: 0, resets: 0 };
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
const WRITES = ['add_favorite', 'remove_favorite', 'submit_location', 'submit_location_edit', 'check_in', 'update_my_profile', 'delete_my_account', 'list_my_favorites'];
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
    if (fn === 'check_in') { acct.checkins++; return reply(200, { checkin_id: `c${acct.checkins}` }); }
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
    env: exportEnv(process.env, HOME_DIR, MOCK_PORT, ANON),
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
const browser = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox', '--disable-gpu', '--no-proxy-server'], env: browserEnv(process.env, HOME_DIR) });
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
const detail = async (page, id = LOC) => { await page.goto(`${base}/location/${id}`); await page.getByRole('heading', { name: 'Mock Park Restroom' }).first().waitFor({ state: 'visible' }); };
const dialog = (page) => page.getByRole('dialog');
const sendBtn = (page) => button(page, 'Send for review');
const lastEdit = () => acct.edits[acct.edits.length - 1];
const signedIn = async (page, next = `/location/${LOC}`) => { await signIn(page, next); await page.getByRole('heading', { name: 'Mock Park Restroom' }).first().waitFor({ state: 'visible' }); await openDisclosure(page, 'More details'); };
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
    facts: { hours: onFirstScreen(/Mo-Su 06:00-22:00/), keyRequired: onFirstScreen(/^Key required$/), purchase: onFirstScreen(/^Purchase required$/), wheelchair: onFirstScreen(/^Wheelchair accessible$/), distance: onFirstScreen(/straight-line/), verification: onFirstScreen(/Verified/) },
    order: (() => { const top = (el) => (el ? el.getBoundingClientRect().top : null); const lst = document.querySelector('[role="list"][aria-label="Amenities and access"]'); const map = document.querySelector('[role="region"][aria-label^="Map showing where"]'); const ci = find(/^(Check in|I.m here: check in)$/i)[0]; const nv = [...document.querySelectorAll('[role="button"]')].find((e) => /Navigate in/.test(e.getAttribute('aria-label') || e.textContent || '')); return { mapAboveInventory: top(map) !== null && top(lst) !== null && top(map) < top(lst), inventoryAboveActions: !!lst && !!ci && !!nv && lst.getBoundingClientRect().bottom <= top(ci) + 1 && lst.getBoundingClientRect().bottom <= top(nv) + 1, actionsTogether: !!ci && !!nv && Math.abs(top(ci) - top(nv)) < 140 }; })(),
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

  const { readFileSync } = await import('node:fs');
  const before = JSON.parse(readFileSync(join(SHOTS, 'metrics-before.json'), 'utf8'));
  const geoCounter = (page) => page.addInitScript(() => { window.__geo = 0; const g = navigator.geolocation; const orig = g.getCurrentPosition.bind(g); g.getCurrentPosition = (...a) => { window.__geo++; return orig(...a); }; });
  const bodyText = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const expanded = (page, name) => button(page, name).getAttribute('aria-expanded');
  const group = (page, name) => page.getByRole('group', { name });

  { // 1. BR-12A: the first screen is identity, hours, the map and the start of the inventory; Check In and Navigate come AFTER the complete inventory (not above the fold)
    const f = metrics['390'].facts; const o = metrics['390'].order;
    check(f.hours && f.verification && f.keyRequired && f.purchase, '390x844: hours, verification and the first inventory items (key, purchase) are on the first screen', JSON.stringify(metrics['390']));
    check(o.mapAboveInventory && o.inventoryAboveActions && o.actionsTogether, '390x844: the map is above the inventory, and Check In and Navigate sit together AFTER the complete inventory', JSON.stringify(o));
    check(metrics['320'].facts.hours && metrics['320'].order.mapAboveInventory && metrics['320'].order.inventoryAboveActions, '320x568: hours are on the first screen (the map and inventory begin below it at this short height), and the actions still follow the inventory');
    check(metrics['390-text200'].facts.hours && metrics['390-text200'].order.inventoryAboveActions, '390x844 at 200% text: hours are on the first screen and the actions still follow the complete inventory (reached by scrolling)');
  }
  { // 2. inline "?" corrections: after each label, 44 px, specific names, the existing moderated sheet, nothing verified automatically
    const { ctx, page } = await newPage();
    await geoCounter(page);
    await detail(page);
    const items = await page.getByRole('listitem').evaluateAll((els) => els.filter((e) => e.getAttribute('aria-label')).map((e) => {
      const q = e.querySelector('[role="button"]'); const lr = e.firstElementChild.getBoundingClientRect(); const qr = q?.getBoundingClientRect();
      return { label: e.getAttribute('aria-label'), q: q?.getAttribute('aria-label') ?? null, after: !!qr && qr.left >= lr.right - 8, w: qr ? Math.round(qr.width) : 0, h: qr ? Math.round(qr.height) : 0 };
    }));
    const byLabel = Object.fromEntries(items.map((i) => [i.label, i]));
    check(byLabel['Wheelchair accessible: Yes']?.q === 'Correct wheelchair access' && byLabel['Baby changing: Yes']?.q === 'Correct baby changing' && byLabel['Key required: No, not required']?.q === 'Correct key or code' && byLabel['Fee required: Yes, required']?.q === 'Correct fee', 'every shown fact has its own specifically named correction control inside the same item (Correct wheelchair access, Correct baby changing, ...)', JSON.stringify(items));
    check(items.every((i) => i.after), 'the control sits immediately AFTER its label in the same group (not in a distant column)', JSON.stringify(items.filter((i) => !i.after)));
    check(items.every((i) => i.w >= 44 && i.h >= 44), 'every correction control keeps at least a 44 px hit area', JSON.stringify(items.map((i) => [i.q, i.w, i.h])));
    check(await button(page, 'Correct hours').count() === 1 && (await button(page, 'Correct hours').boundingBox()).width >= 44, 'hours has its own named control: Correct hours (44 px)');
    await openDisclosure(page, 'More details');
    check(await button(page, 'Add cold water').count() === 1 && await button(page, 'Correct hot water').count() + await button(page, 'Add hot water').count() >= 1, 'not-reported facts offer Add <fact> (the stronger mark), known ones Correct <fact>, reachable under More details');
    await button(page, 'Correct wheelchair access').focus();
    const ring = await page.evaluate(() => { const e = document.activeElement; const c = getComputedStyle(e); return { name: e.getAttribute('aria-label'), ow: parseFloat(c.outlineWidth), os: c.outlineStyle }; });
    check(ring.name === 'Correct wheelchair access' && ring.ow > 0 && ring.os !== 'none', 'a correction control shows a visible focus ring', JSON.stringify(ring));
    check(await page.evaluate(() => window.__geo) === 0 && acct.checkins === 0 && acct.edits.length === 0, 'opening the page and its disclosures makes no write and asks for no location');
    await ctx.close();
  }
  { // 3. the ? opens the existing sheet; a proposal is pending, never an automatic change; check-in is separate
    const { ctx, page } = await newPage();
    await signedIn(page);
    const e0 = acct.edits.length;
    await button(page, 'Correct wheelchair access').click();
    await dialog(page).waitFor({ state: 'visible' });
    check(await text(page, 'Listed now: yes'), 'the inline ? opens the existing correction sheet for that fact');
    await page.getByRole('radio', { name: 'No', exact: true }).click(); await acceptAttestation(page); await sendBtn(page).click(); await text(page, 'Sent for review');
    check(acct.edits.length === e0 + 1 && JSON.stringify(lastEdit().p_proposed) === '{"wheelchair_accessible":false}' && lastEdit().p_attested === true, 'one single-field proposal is sent through the existing moderated path', JSON.stringify(lastEdit()));
    check(await text(page, 'won’t change until a person has checked it'), 'the sheet says a person reviews it before anything changes');
    await button(page, 'Done').click(); await dialog(page).waitFor({ state: 'detached' });
    check(await text(page, 'Wheelchair accessible') && await text(page, 'Verified Sep 2026') && acct.checkins === 0, 'the listing is unchanged and still shows its real verification; no check-in was made');
    await ctx.close();
  }
  { // 4. disclosures: labeled, collapsed, expanded state, reading order, keyboard, focus, content parity
    const { ctx, page } = await newPage();
    await detail(page);
    for (const name of ['More details', 'About these details', 'Save, rate or report']) check(await expanded(page, name) === 'false', `${name}: collapsed by default and announced as such`);
    check(await page.getByText('Cold water not reported').count() === 0 && await page.getByText('Where: Behind the pavilion').count() === 0, 'collapsed content is not rendered (so it is never read or tabbed into)');
    await button(page, 'More details').click();
    check(await expanded(page, 'More details') === 'true' && await text(page, 'Where: Behind the pavilion'), 'opening More details shows the Where note, and says expanded');
    check(await button(page, 'More details').getAttribute('aria-controls') === await group(page, 'More details').getAttribute('id'), 'the header controls the panel that follows it');
    const order = await page.evaluate(() => { const hdr = document.querySelector('[role="button"][aria-label="More details"]'); const panel = document.querySelector('[role="group"][aria-label="More details"]'); return !!hdr && !!panel && (hdr.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 && hdr.parentElement === panel.parentElement; });
    check(order, 'reading order: the panel comes right after its header');
    // keyboard: focus stays on the header, Enter and Space toggle
    await button(page, 'About these details').focus();
    await page.keyboard.press('Enter');
    check(await expanded(page, 'About these details') === 'true' && await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'About these details'), 'Enter opens a disclosure and focus stays on its header');
    check(await text(page, 'Verified Sep 2026: Open Stall confirmed this restroom exists') && await text(page, '“Not reported” means unknown, not “no”') && await text(page, '© Test Contributors') && await text(page, 'Ratings come from signed-in community members'), 'About these details keeps the verification meaning, the caveat, the attribution and the rating note');
    await page.keyboard.press('Space');
    check(await expanded(page, 'About these details') === 'false' && await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'About these details'), 'Space closes it and focus stays put');
    check(await bodyText(page).then((t) => (t.match(/© Test Contributors/g) ?? []).length) === 1, 'the source attribution stays visible when About is collapsed (it is never hidden behind the disclosure)');
    check((await button(page, 'About these details').boundingBox()).height >= 44, 'a disclosure header keeps a 44 px target');
    await ctx.close();
  }
  { // 5. map, external navigation and the pin correction remain; wide layout; no sideways scroll at narrow widths and large text
    const { ctx, page } = await newPage();
    await detail(page);
    check(await button(page, 'Travel mode and pin').count() === 1 && await page.getByRole('button', { name: /^Navigate in / }).count() === 1, 'the map disclosure and exactly one Navigate button remain (outside the disclosure)');
    await button(page, 'Travel mode and pin').click();
    check(await page.getByLabel('Map showing where Mock Park Restroom is').count() >= 1 && await page.getByRole('radiogroup', { name: 'Travel mode' }).count() + await page.getByRole('group', { name: 'Travel mode' }).count() >= 1, 'opening the disclosure shows the map preview and the travel-mode choice');
    await button(page, 'Pin in the wrong place?').click(); await dialog(page).waitFor({ state: 'visible' });
    check(await text(page, 'Current pin') || await dialog(page).count() === 1, 'the pin correction path still opens its sheet');
    await ctx.close();
    for (const [w, h, tag] of [[320, 568, '320'], [390, 844, '390']]) {
      const c = await newPage({ width: w, height: h });
      await detail(c.page);
      await openDisclosure(c.page, 'More details'); await openDisclosure(c.page, 'About these details'); await openDisclosure(c.page, 'Save, rate or report');
      check(!(await overflowX(c.page)), `${tag}: nothing scrolls sideways with every disclosure open`);
      await scaleText(c.page, 2); await c.page.waitForTimeout(300);
      check(!(await overflowX(c.page)), `${tag} at 200% text: nothing scrolls sideways with every disclosure open`);
      await c.page.screenshot({ path: join(SHOTS, `after-${tag}-text200-open.png`) });
      await c.ctx.close();
    }
    const wide = await newPage({ width: 1100, height: 800 });
    await detail(wide.page);
    const cb = await button(wide.page, 'Check in').boundingBox(); const invb = await wide.page.getByRole('list', { name: 'Amenities and access' }).boundingBox(); const mapb = await wide.page.getByRole('region', { name: /^Map showing where/ }).boundingBox();
    check(cb && invb && mapb && mapb.x > invb.x + 250 && cb.y >= invb.y + invb.height - 2, 'wide: the map column sits beside the inventory, and Check In follows the complete inventory', JSON.stringify({ cb, invb, mapb }));
    await wide.page.screenshot({ path: join(SHOTS, 'after-wide.png') });
    await wide.ctx.close();
  }
  { // 6. Check In (signed in): explicit gesture only, optional confirmation, truthful outcomes, no automatic repeat
    const { ctx, page } = await newPage();
    await geoCounter(page);
    await signedIn(page);
    const ci0 = acct.checkins;
    check(await page.evaluate(() => window.__geo) === 0 && acct.checkins === ci0, 'signed in and just viewing: no location request and no write');
    await button(page, 'Check in').click();
    await text(page, 'Checked in. Thanks!');
    check(acct.checkins === ci0 + 1 && await page.evaluate(() => window.__geo) === 1, 'Check in asks for the position once, from the gesture, and records one check-in');
    check(await group(page, 'Optional: anything to add?').count() === 1 && await text(page, 'does not verify this restroom'), 'a short optional confirmation appears and says a check-in does not verify the restroom');
    check(!/points|\+\d+ pts/i.test(await bodyText(page)) && await text(page, 'Verified Sep 2026'), 'no points are shown or promised, and the verification line is unchanged');
    const ed0 = acct.edits.length;
    check(await group(page, 'Optional: anything to add?').getByRole('button', { name: 'Skip' }).count() === 1, 'it offers Skip (no rating or answer is required)');
    // a volunteered correction goes through the separate moderated path
    await group(page, 'Optional: anything to add?').getByRole('button', { name: 'Add cold water' }).click();
    await dialog(page).waitFor({ state: 'visible' });
    await page.getByRole('radio', { name: 'Yes', exact: true }).click(); await acceptAttestation(page); await sendBtn(page).click(); await text(page, 'Sent for review');
    check(acct.edits.length === ed0 + 1 && JSON.stringify(lastEdit().p_proposed) === '{"has_cold_water":true}' && acct.checkins === ci0 + 1, 'a volunteered correction is a separate single-field proposal; the check-in count is unchanged');
    await button(page, 'Done').click(); await dialog(page).waitFor({ state: 'detached' });
    await group(page, 'Optional: anything to add?').getByRole('button', { name: 'Skip' }).click();
    check(await group(page, 'Optional: anything to add?').count() === 0 && acct.edits.length === ed0 + 1, 'Skip closes the confirmation and sends nothing');
    await ctx.close();
  }
  { // 7. Check In outcomes: double tap, uncertain, server failure, denied location, signed out
    const { ctx, page } = await newPage();
    await signedIn(page);
    const c0 = acct.checkins;
    await doubleActivate(page, 'Check in');
    await text(page, 'Checked in. Thanks!');
    check(acct.checkins === c0 + 1, 'a same-tick double activation records exactly one check-in', String(acct.checkins - c0));
    lose = { fn: 'check_in', times: 1 };
    const c1 = acct.checkins;
    await button(page, 'Check in').click();
    check(await page.getByRole('alert').filter({ hasText: /couldn’t confirm whether your check-in was recorded/ }).first().waitFor({ state: 'visible' }).then(() => true, () => false), 'a lost response is reported as not confirmed');
    await page.waitForTimeout(1200);
    check(acct.checkins === c1 + 1 && !/Checked in\. Thanks/.test(await bodyText(page).then((t) => t.split('Not confirmed')[1] ?? '')), 'the unconfirmed check-in is not retried automatically and no success is claimed', String(acct.checkins - c1));
    inject = { status: 500, body: { message: 'boom' }, times: 1 };
    const c2 = acct.checkins;
    await button(page, 'Check in').click();
    check(await page.getByRole('alert').first().waitFor({ state: 'visible' }).then(() => true, () => false) && acct.checkins === c2 && await group(page, 'Optional: anything to add?').count() === 0, 'a server failure is announced, writes nothing and shows no confirmation');
    await ctx.close();
    const denied = await newPage({ geolocation: null });
    await geoCounter(denied.page);
    await signedIn(denied.page);
    const c3 = acct.checkins;
    await button(denied.page, 'Check in').click();
    check(await text(denied.page, 'We need your location to confirm you’re at the restroom') && acct.checkins === c3, 'denied location: it says so, nothing is written and the position is not stored');
    await denied.ctx.close();
    const out = await newPage();
    await geoCounter(out.page);
    await detail(out.page);
    const c4 = acct.checkins;
    await button(out.page, 'Check in').click();
    await out.page.waitForURL((u) => u.pathname.includes('/auth/sign-in'));
    check(decodeURIComponent(new URL(out.page.url()).searchParams.get('next') ?? '') === `/location/${LOC}`, 'signed out: Check in goes to sign-in and returns to this restroom');
    await fill(out.page, 'Email', USER.email); await fill(out.page, 'Password', GOOD_PW);
    await button(out.page, 'Sign in').click();
    await out.page.getByRole('heading', { name: 'Mock Park Restroom' }).first().waitFor({ state: 'visible' });
    check(acct.checkins === c4 && await out.page.evaluate(() => window.__geo) === 0, 'returning from sign-in writes nothing and requests no location (the person presses Check in again)');
    await out.ctx.close();
  }
  check(external.length === 0, 'no request left the test machine', external.slice(0, 3).join(' '));
} finally { await browser.close(); mock.closeAllConnections?.(); mock.close(); app.close(); }
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
