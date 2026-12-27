#!/usr/bin/env node
// BR-12B real-browser acceptance for the Nearby Home/List/Map interaction: three equal top controls, floating bottom search above the navigation,
// the featured closest-match card (small map, complete inventory, direct navigation), positive-only compact rows, and the pin -> card below the map.
// (Same local-mock harness as the discovery suite.)
// (R1 original header follows) Real-browser test of the public discovery experience (R1: home, list/map, filters, navigation, states)
// against a LOCAL MOCK of the REST API. Builds the actual Expo web export and drives it with Playwright
// (headless Chromium). Signed-out throughout: discovery never needs an account. Contacts no real service:
// every non-local request (map tiles, fonts) is aborted. Also writes screenshots to docs/evidence/br12b/.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { Buffer } from 'node:buffer';
import { deflateSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

const root = new URL('..', import.meta.url).pathname;
const MOCK_PORT = 54398;
const ANON = 'mock-anon-key-not-real';
const SHOTS = join(root, 'docs/evidence/br12b');
const HERE = { latitude: 44.5263, longitude: -109.0565, accuracy: 10 };

function findChrome() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const base = '/opt/pw-browsers';
  if (existsSync(base)) for (const d of readdirSync(base).sort().reverse()) for (const rel of ['chrome-linux/headless_shell', 'chrome-linux/chrome']) if (existsSync(join(base, d, rel))) return join(base, d, rel);
  for (const app of ['Google Chrome', 'Chromium']) for (const home of ['', process.env.HOME ?? '']) { const p = `${home}/Applications/${app}.app/Contents/MacOS/${app}`; if (existsSync(p)) return p; }
  for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) { const r = spawnSync('which', [n], { encoding: 'utf8' }); if (r.status === 0) return r.stdout.trim(); }
  throw new Error('No Chrome/Chromium found (set CHROME_BIN).');
}

// ---------------------------------------------------------------- mock backend
const row = (o) => ({ id: o.id, name: o.name, address_line: o.address ?? null, city: 'Cody', region: 'WY', postal_code: null, latitude: o.lat, longitude: -109.0565,
  verification: o.verification, last_verified_at: o.verification === 'verified' ? '2026-09-01T00:00:00Z' : null, opening_hours: null, fee_required: o.fee ?? null,
  key_required: o.key ?? null, purchase_required: o.purchase ?? null, wheelchair_accessible: o.wheelchair ?? null, gender_neutral: null, baby_changing: null,
  has_hot_water: null, has_cold_water: null, access_location: null, average_rating: o.rating ?? null, rating_count: o.count ?? 0, attribution: null, distance_m: null });
const ROWS = [
  row({ id: '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d01', name: 'Cody Library Restroom', address: '1 Library Way', lat: 44.5273, verification: 'verified', key: false, purchase: false, wheelchair: true, rating: 4.5, count: 12 }),
  row({ id: '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d02', name: 'Park Pavilion Restroom', lat: 44.53, verification: 'unverified' }),
  row({ id: '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d03', name: 'Corner Gas Station', address: '9 Main St', lat: 44.534, verification: 'verified', key: true, purchase: true, rating: 3, count: 4 }),
  row({ id: '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d04', name: 'Far Trailhead Restroom', lat: 44.538, verification: 'unverified', wheelchair: true }),
  // beyond the 1 mile default radius from HERE (about 2.3 mi), so it appears only after choosing a farther distance
  row({ id: '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d05', name: 'Distant Overlook Restroom', lat: 44.56, verification: 'unverified' }),
];
// flat tile so the small map reaches its honest QA-placeholder state instead of a tile-error notice
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
const flatPng = (w, h, rgb) => { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2]; } return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); };
const TILE = flatPng(256, 256, [221, 224, 229]);
const ORDER = ROWS.slice(0, 4).map((r) => r.name);
let mode = 'ok'; // ok | error | empty | network
const requests = [];
const mock = createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${MOCK_PORT}`);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let body = ''; for await (const c of req) body += c;
  const json = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(obj)); };
  requests.push({ path: u.pathname, auth: req.headers.authorization ?? null });
  if (u.pathname === '/rest/v1/rpc/nearby_locations') {
    if (mode === 'network') return req.socket.destroy();
    if (mode === 'error') return json(500, { message: 'boom' });
    return json(200, mode === 'empty' ? [] : ROWS);
  }
  if (u.pathname === '/rest/v1/rpc/nearest_verified_location') return json(200, []);
  if (u.pathname === '/rest/v1/rpc/get_public_location') {
    const id = JSON.parse(body || '{}').p_id;
    return json(200, ROWS.filter((r) => r.id === id));
  }
  if (/^\/tiles\/\d+\/\d+\/\d+\.png$/.test(u.pathname)) { res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', ...cors }); return res.end(TILE); }
  return json(404, { msg: 'not mocked' });
});
await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));

// ---------------------------------------------------------------- build + serve the web app
// E2E_HOMEMAP_REUSE_BUILD=<dir> reuses (and keeps) a previous export for quick local iteration; CI never sets it.
const reuse = process.env.E2E_HOMEMAP_REUSE_BUILD;
const out = reuse && existsSync(join(reuse, 'index.html')) ? reuse : reuse ?? mkdtempSync(join(tmpdir(), 'open-stall-homemap-'));
if (!existsSync(join(out, 'index.html'))) {
  execFileSync('npx', ['expo', 'export', '--clear', '--platform', 'web', '--output-dir', out], {
    cwd: join(root, 'apps/mobile'), stdio: 'inherit',
    env: { ...process.env, EXPO_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${MOCK_PORT}`, EXPO_PUBLIC_SUPABASE_ANON_KEY: ANON, EXPO_PUBLIC_MAP_ATTRIBUTION: 'QA mock tiles', EXPO_PUBLIC_MAP_TILE_PLACEHOLDER: '1', EXPO_PUBLIC_MAP_TILE_URL: `http://127.0.0.1:${MOCK_PORT}/tiles/{z}/{x}/{y}.png` },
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
// SDK 58: expo-router commits the browser URL a moment AFTER the screen renders (about one frame), so an assertion that reads the URL right after click() raced it. Read it only once it has stopped changing (bounded; the assertions still compare the final URL).
const urlSettled = async (p, quietMs = 150, maxMs = 4000) => { const t0 = Date.now(); let last = p.url(); let since = Date.now(); while (Date.now() - t0 < maxMs) { await p.waitForTimeout(25); const u = p.url(); if (u !== last) { last = u; since = Date.now(); } else if (Date.now() - since >= quietMs) break; } return p.url(); };
// SDK 58 loads each route as its own chunk, so a freshly opened screen can render a few hundred ms after the URL changes. Count a locator once it reaches the expected number (stable for 150 ms; 400 ms when the expected count is 0), or give up after 3 s and return what is there (the assertion still compares the count).
const awaitCount = async (loc, want, maxMs = 3000) => { const t0 = Date.now(); let n = await loc.count(); let since = Date.now(); while (Date.now() - t0 < maxMs) { await loc.page().waitForTimeout(50); const m = await loc.count(); if (m !== n) { n = m; since = Date.now(); } else if (n === want && Date.now() - since >= (want === 0 ? 400 : 150)) break; } return n; };
const browser = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox', '--disable-gpu', '--no-proxy-server'] });
const newPage = async ({ width = 390, height = 844, geolocation = true, at = HERE } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height }, ...(geolocation ? { permissions: ['geolocation'], geolocation: at } : {}) });
  await ctx.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.protocol === 'data:') return route.continue();
    external.push(url.href);
    return route.abort();
  });
  const page = await ctx.newPage();
  if (process.env.E2E_DEBUG) page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 400)));
  page.setDefaultTimeout(15000);
  return { ctx, page };
};
const text = (page, t) => page.getByText(t, { exact: false }).filter({ visible: true }).first().waitFor({ state: 'visible' }).then(() => true, () => false);
/** The filter sheet slides in and out, so wait for the dialog to be (in)active instead of reading it at once. */
const dialogOpen = (page) => page.getByRole('dialog', { name: 'Filters' }).waitFor({ state: 'visible' }).then(() => true, () => false);
const dialogClosed = (page) => page.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false);
const button = (page, name) => page.getByRole('button', { name, exact: true });
// BR-12B: the closest match is the featured place card (name = level-3 heading), the rest are compact list rows.
const cardNames = (page) => page.locator('[data-testid="place-card"] [aria-level="3"], [role="listitem"] [role="heading"]').allInnerTexts();
/** Tab until the focused element's accessible name includes `needle`. Returns whether it got there. */
async function tabTo(page, needle, max = 60) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    const n = await page.evaluate(() => { const el = document.activeElement; return el ? (el.getAttribute('aria-label') || (el.textContent || '').trim()) : ''; });
    if (n.includes(needle)) return true;
  }
  return false;
}
async function findNearestAny(page) {
  await page.goto(`${base}/`);
  await button(page, 'Find Nearest Restroom').click();
  return true;
}
async function findNearest(page) {
  await page.goto(`${base}/`);
  await button(page, 'Find Nearest Restroom').click();
  return text(page, 'Cody Library Restroom');
}


const REGION = '[role="region"][aria-label^="Map of nearby"]';
const scaleText = (page, k) => page.evaluate((f) => {
  for (const el of document.querySelectorAll('body *')) {
    const c = getComputedStyle(el);
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) { el.style.fontSize = `${parseFloat(c.fontSize) * f}px`; if (c.lineHeight !== 'normal') el.style.lineHeight = `${parseFloat(c.lineHeight) * f}px`; }
  }
}, k);
const geometry = (page) => page.evaluate(() => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width, height: b.height }; };
  const radio = (n) => document.querySelector(`[role="radio"][aria-label="${n}"]`);
  const filters = [...document.querySelectorAll('[role="button"]')].find((e) => /^Show filters/.test(e.getAttribute('aria-label') || ''));
  return {
    list: r(radio('List')), map: r(radio('Map')), filters: r(filters),
    search: r(document.querySelector('input[aria-label="Search these restrooms"]')),
    searchWrap: r((() => { for (let a = document.querySelector('input[aria-label="Search these restrooms"]')?.parentElement; a; a = a.parentElement) if (getComputedStyle(a).position === 'absolute') return a; return null; })()),
    nav: r(document.querySelector('[role="navigation"][aria-label="Main"]')),
    add: r([...document.querySelectorAll('[role="link"]')].find((e) => /Add a restroom/.test(e.getAttribute('aria-label') || ''))),
    vh: innerHeight, vw: innerWidth, sw: document.documentElement.scrollWidth,
  };
});
const state = (page) => page.evaluate(() => ({ path: location.pathname }));

try {
  // 1. Phone 390x844: three equal controls, selected-state semantics, floating search above the nav
  for (const [w, h, label] of [[390, 844, '390'], [320, 640, '320']]) {
    const { ctx, page } = await newPage({ width: w, height: h });
    check(await findNearest(page), `${label}: results appear`);
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(SHOTS, `after-${label}-first-screen.png`) });
    const g = await geometry(page);
    const widths = [g.list.width, g.map.width, g.filters.width];
    check(Math.max(...widths) - Math.min(...widths) <= 3, `${label}: List | Map | Filters are three equal-width controls (${widths.map((x) => Math.round(x)).join(' / ')})`);
    const heights = [g.list.height, g.map.height, g.filters.height];
    check(Math.min(...heights) >= 44 && Math.max(...heights) - Math.min(...heights) <= 2, `${label}: the three controls are equal height and at least 44 px (${heights.map((x) => Math.round(x)).join(' / ')})`);
    check(Math.abs(g.list.top - g.map.top) <= 1 && Math.abs(g.list.top - g.filters.top) <= 1, `${label}: they sit in one row`);
    check((await page.getByRole('radiogroup', { name: 'Results view' }).getByRole('radio').count()) === 2 && (await page.getByRole('radio', { name: 'List' }).getAttribute('aria-checked')) === 'true' && (await page.getByRole('radio', { name: 'Map' }).getAttribute('aria-checked')) === 'false', `${label}: List and Map are one mutually exclusive group with List selected`);
    check((await page.getByRole('button', { name: 'Show filters' }).getAttribute('aria-haspopup')) === 'dialog' && (await page.getByRole('button', { name: 'Show filters' }).getAttribute('aria-checked')) === null, `${label}: Filters is a dialog-opening button, not a view option`);
    // floating search: above the navigation, inside the viewport, never overlapping the bar
    check(g.search && g.nav && g.search.bottom <= g.nav.top + 0.5 && g.search.top > g.filters.bottom && g.search.bottom <= g.vh, `${label}: search floats above the bottom navigation (search ${Math.round(g.search.top)}-${Math.round(g.search.bottom)}, nav top ${Math.round(g.nav.top)})`);
    check(g.sw <= g.vw + 1, `${label}: no horizontal scrolling`);
    // content reserves the space: scroll to the end; the last link is not under the search
    await page.evaluate(() => document.querySelector('[role="main"]').scrollIntoView(false));
    await page.mouse.wheel(0, 5000); await page.waitForTimeout(300);
    const end = await geometry(page);
    check(end.add && end.search && end.add.bottom <= end.searchWrap.top + 1, `${label}: after scrolling to the end the last control sits above the floating search (${Math.round(end.add?.bottom)} <= ${Math.round(end.searchWrap?.top)})`);
    // typing keeps it in place and narrows the results
    const sb = page.getByLabel('Search these restrooms', { exact: true });
    await sb.focus(); await page.keyboard.type('gas');
    const typed = await geometry(page);
    check(typed.search.bottom <= typed.nav.top + 0.5 && typed.search.top >= 0, `${label}: while typing, the search stays above the navigation and on screen`);
    check(await text(page, '1 restroom matches “gas”'), `${label}: typing narrows the loaded results locally`);
    if (label === '390') await page.screenshot({ path: join(SHOTS, 'after-390-search.png') });
    await ctx.close();
  }

  // 2. 200% text at 390: the row wraps instead of clipping, search still above the nav
  {
    const { ctx, page } = await newPage();
    await findNearest(page); await scaleText(page, 2); await page.waitForTimeout(500);
    const g = await geometry(page);
    check(g.search.bottom <= g.nav.top + 0.5 && g.sw <= g.vw + 1, `200% text: the floating search stays above the nav and nothing scrolls sideways (${Math.round(g.search.bottom)} <= ${Math.round(g.nav.top)})`);
    const clipped = await page.evaluate(() => [...document.querySelectorAll('[role="radio"],[aria-label^="Show filters"]')].filter((e) => e.scrollWidth > e.clientWidth + 1).length);
    check(clipped === 0, '200% text: no control label is clipped', String(clipped));
    await page.screenshot({ path: join(SHOTS, 'after-390-text200.png') });
    await ctx.close();
  }

  // 3. Featured card (List view)
  {
    const { ctx, page } = await newPage();
    await findNearest(page);
    const card = page.locator('[data-testid="place-card"]').first();
    check((await page.locator('[data-testid="place-card"]').count()) === 1 && (await card.getByRole('heading', { name: 'Nearest', level: 2 }).count()) === 1, 'List view shows exactly one featured card headed "Nearest"');
    check((await card.locator('[aria-level="3"]').innerText()) === 'Cody Library Restroom', 'the featured card is the nearest restroom');
    check((await page.getByText('Cody Library Restroom', { exact: true }).count()) === 1, 'the closest match appears once (it is not repeated in the list below)');
    check((await page.locator('[role="list"]:not([aria-label]) [role="listitem"]').count()) === 3, 'the other three restrooms are compact rows below');
    const inv = card.getByRole('list', { name: 'Amenities and access' }).getByRole('listitem');
    check((await inv.count()) === 8, 'the featured card shows all eight inventory items');
    const spoken = await inv.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    check(spoken.join('|') === ['Key required: No, not required', 'Purchase required: No, not required', 'Fee required: Not reported', 'Wheelchair accessible: Yes', 'Gender-neutral: Not reported', 'Baby changing: Not reported', 'Hot water: Not reported', 'Cold water: Not reported'].join('|'), 'the inventory states every item in words, unknowns as Not reported (no inferred No)', spoken.join(' | '));
    const m = await card.locator('.leaflet-container').first().boundingBox();
    const nm = await card.locator('[aria-level="3"]').boundingBox();
    check(m && nm && m.height >= 100 && m.height <= 200 && m.y > nm.y, `a small functional map sits near the top of the card, below the name (${Math.round(m?.height ?? 0)} px)`);
    check((await card.locator('path.leaflet-interactive, .leaflet-marker-icon').count()) >= 1, 'the small map shows the restroom pin');
    const navBtn = card.getByRole('button', { name: /^Navigate in / });
    const nb = await navBtn.boundingBox(); const lb = await card.getByRole('link', { name: /^Cody Library Restroom\./ }).boundingBox();
    check(nb.height >= 44 && nb.y >= lb.y + lb.height - 1, 'Navigate is a separate 44 px target below the profile link (no overlap)');
    const checkIn = card.getByRole('button', { name: 'Check in', exact: true });
    const cb = await checkIn.boundingBox();
    const last = await inv.last().boundingBox();
    check(cb.height >= 44 && Math.max(cb.y + cb.height, nb.y + nb.height) < last.y && nb.y + nb.height < 727, 'Both actions precede the inventory and clear search');
    await card.getByRole('button', { name: 'Correct key or code' }).click();
    await page.getByRole('dialog').waitFor();
    check(await page.getByText(/^Yes means a key or an access code is required/).count() === 1 && (await state(page)).path === '/', 'key explanation and moderated correction open without opening the profile');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await card.getByRole('radio', { name: 'Bike' }).click();
    await navBtn.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: join(SHOTS, 'after-390-actions.png') });
    // Navigate opens a destination-only maps link and does NOT open the profile
    const before = requests.filter((r) => r.path.startsWith('/rest/')).length;
    const popupP = page.context().waitForEvent('page');
    await navBtn.click();
    const popup = await popupP; await popup.waitForLoadState('domcontentloaded').catch(() => {});
    const dir = external.filter((u) => u.includes('google.com/maps/dir')).pop() ?? popup.url();
    check(/destination=-?\d+\.\d+,-?\d+\.\d+/.test(dir) && !/origin=/.test(dir) && !dir.includes('44.5263'), 'Navigate hands only the destination to the maps app (no origin, not the user position)', dir);
    check(dir.includes('travelmode=bicycling'), 'Bike is passed to external directions');
    await popup.close().catch(() => {});
    check((await state(page)).path === '/' && requests.filter((r) => r.path.startsWith('/rest/')).length === before, 'pressing Navigate did not open the profile and made no service request');
    // tapping the card opens the profile
    await card.getByRole('link', { name: /^Cody Library Restroom\./ }).click();
    check(/\/location\//.test((await urlSettled(page))), 'tapping the card opens the full profile');
    await page.goBack(); await urlSettled(page);
    await page.screenshot({ path: join(SHOTS, 'after-390-list.png') });
    await ctx.close();
  }

  // 4. Compact rows: positive amenities and required restrictions only; unknown stays honest; closest match follows search/filters
  {
    const { ctx, page } = await newPage();
    await findNearest(page);
    const rows = page.locator('[role="list"]:not([aria-label])');
    const text3 = (await rows.innerText()).replace(/\s+/g, ' ');
    check(!/\bNo (key|purchase|fee|baby|hot)|Not wheelchair|Not gender/.test(text3), 'rows never list a confirmed-negative or "not required" fact', text3);
    check(/Key needed/.test(text3) && /Purchase needed/.test(text3) && /Wheelchair/.test(text3) && /not reported/i.test(text3), 'rows keep required restrictions and available amenities, and an unknown group');
    // search: the featured card follows the closest MATCH and says so
    const sb = page.getByLabel('Search these restrooms', { exact: true });
    await sb.fill('trail');
    check((await page.locator('[data-testid="place-card"] [aria-level="3"]').innerText()) === 'Far Trailhead Restroom' && (await page.locator('[data-testid="place-card"]').getByRole('heading', { name: 'Closest match', level: 2 }).count()) === 1, 'search: the featured card becomes the closest match and is headed "Closest match"');
    check((await page.locator('[role="list"]:not([aria-label]) [role="listitem"]').count()) === 0, 'search: no other rows and no duplicate of the closest match');
    await sb.fill('zzzz');
    check(await text(page, 'No restrooms match “zzzz”') && (await page.locator('[data-testid="place-card"]').count()) === 0, 'search with no results leaves no stale card');
    await sb.fill('');
    // saved filter: Verified only -> the closest verified restroom is featured with the match label
    await page.getByRole('button', { name: 'Show filters' }).click(); await dialogOpen(page);
    await page.getByRole('dialog', { name: 'Filters' }).getByRole('checkbox', { name: 'Verified only', exact: true }).click();
    await page.getByRole('dialog', { name: 'Filters' }).getByRole('button', { name: 'Apply filters' }).click(); await dialogClosed(page);
    check((await page.locator('[data-testid="place-card"]').getByRole('heading', { name: 'Closest match', level: 2 }).count()) === 1 && (await page.locator('[data-testid="place-card"] [aria-level="3"]').innerText()) === 'Cody Library Restroom', 'with a saved filter the featured card is the closest filtered match');
    await page.getByRole('button', { name: 'Show filters, 1 active' }).click(); await dialogOpen(page);
    await page.getByRole('dialog', { name: 'Filters' }).getByRole('checkbox', { name: 'Baby changing', exact: true }).click();
    await page.getByRole('dialog', { name: 'Filters' }).getByRole('button', { name: 'Apply filters' }).click(); await dialogClosed(page);
    check(await text(page, 'No restrooms match your filters') && (await page.locator('[data-testid="place-card"]').count()) === 0, 'filters with no match leave no stale card');
    await ctx.close();
  }

  // 5. Map view: pin -> compact card below the map; card and Navigate are isolated; stale selection recovers
  {
    const { ctx, page } = await newPage();
    await findNearest(page);
    await page.getByRole('radio', { name: 'Map' }).click();
    await page.locator(REGION).first().waitFor({ state: 'visible' });
    const pins = page.locator(`${REGION} path.leaflet-interactive`);
    await pins.first().waitFor({ state: 'attached' });
    check((await pins.count()) >= 4, 'the map shows a pin for each restroom (and my position)');
    const card = page.locator('[data-testid="place-card"]');
    check((await card.count()) === 1 && (await card.locator('[aria-level="2"]').innerText()) === 'Cody Library Restroom', 'with nothing selected the card below the map describes the closest match (a valid state)');
    const mb = await page.locator(REGION).first().boundingBox(); const cb = await card.boundingBox();
    check(cb.y >= mb.y + mb.height - 1, `the card sits BELOW the map (map bottom ${Math.round(mb.y + mb.height)}, card top ${Math.round(cb.y)})`);
    check(await card.getByTestId('pin-facts').count() === 1 && await card.getByRole('button', { name: /^Navigate in / }).count() === 1 && await card.getByRole('button',{name:'Check in'}).count() === 1, 'selected card keeps compact facts, Check in and Navigate');
    check((await card.locator('#featured-map').count()) === 0 && (await card.getByRole('heading', { name: 'Nearest', level: 2 }).count()) === 0, 'the map card has no second small map or "Nearest" heading');
    const reqs = requests.filter((r) => r.path.startsWith('/rest/')).length;
    for (const [i, name] of [[1, 'Park Pavilion Restroom'], [2, 'Corner Gas Station'], [3, 'Far Trailhead Restroom']]) {
      await pins.nth(i).dispatchEvent('click'); await page.waitForTimeout(200);
      check((await card.locator('[aria-level="2"]').innerText()) === name && (await state(page)).path === '/', `selecting pin ${i + 1} updates the card to ${name} without leaving the map`);
    }
    check(requests.filter((r) => r.path.startsWith('/rest/')).length === reqs, 'selecting pins makes no service request');
    check((await page.getByRole('radio', { name: 'Map' }).getAttribute('aria-checked')) === 'true' && (await page.getByLabel('Search these restrooms', { exact: true }).isVisible()) && (await page.getByRole('button', { name: 'Show filters' }).isVisible()), 'search, filters and the view controls stay available in Map view');
    await page.screenshot({ path: join(SHOTS, 'after-390-map.png') });
    // a selection that is filtered away falls back to a valid state
    await page.getByLabel('Search these restrooms', { exact: true }).fill('library');
    check((await card.locator('[aria-level="2"]').innerText()) === 'Cody Library Restroom' && (await card.count()) === 1, 'when the selected restroom is filtered out the card shows a valid restroom (the closest match)');
    await page.getByLabel('Search these restrooms', { exact: true }).fill('zzzz');
    check((await card.count()) === 0, 'with no results the map card is cleared');
    await page.getByLabel('Search these restrooms', { exact: true }).fill('');
    await pins.nth(2).dispatchEvent('click'); await page.waitForTimeout(200);
    // Navigate does not open the profile
    const popupP = page.context().waitForEvent('page');
    await card.getByRole('button', { name: /^Navigate in / }).click();
    const popup = await popupP; await popup.close().catch(() => {});
    check((await state(page)).path === '/', 'pressing Navigate on the map card did not open the profile');
    // tapping the card opens the profile of the SELECTED restroom
    await card.getByRole('link', { name: /^Corner Gas Station\./ }).click();
    check(/\/location\//.test(await urlSettled(page)) && await text(page, 'Corner Gas Station'), 'tapping the map card opens the selected restroom profile');
    await ctx.close();
  }

  // 6. Wide: same top row, map beside the list/cards
  {
    const { ctx, page } = await newPage({ width: 1280, height: 800 });
    await findNearest(page);
    const g = await geometry(page);
    const widths = [g.list.width, g.map.width, g.filters.width];
    check(Math.max(...widths) - Math.min(...widths) <= 3 && g.search.bottom <= g.nav.top + 0.5, `wide: three equal controls and the floating search above the nav (${widths.map((x) => Math.round(x)).join(' / ')})`);
    const card = await page.locator('[data-testid="place-card"]').boundingBox(); const mp = await page.locator(REGION).first().boundingBox();
    check(card.x + card.width <= mp.x + 1, 'wide: the featured card sits beside the nearby map, not over it');
    await page.getByRole('radio', { name: 'Map' }).click();
    await page.locator(`${REGION} path.leaflet-interactive`).nth(1).dispatchEvent('click'); await page.waitForTimeout(200);
    check((await page.locator('[data-testid="place-card"] [aria-level="2"]').innerText()) === 'Park Pavilion Restroom', 'wide: Map view also updates the card from a pin');
    await page.screenshot({ path: join(SHOTS, 'after-wide-map.png') });
    await ctx.close();
  }

  // 7. Anonymous discovery: public key only, no account prompt, no extra requests
  {
    const nearby = requests.filter((r) => r.path === '/rest/v1/rpc/nearby_locations');
    check(nearby.length > 0 && nearby.every((r) => r.auth === `Bearer ${ANON}`), 'discovery uses only the public anon key');
    check(external.every((u) => /tile|openstreetmap|fonts|gstatic|google\.com\/maps\/dir/i.test(u)), 'the only external requests were map tiles/fonts and the user-triggered directions link');
  }
} finally {
  await browser.close();
  mock.close(); app.close();
  if (!reuse) rmSync(out, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failures} failed.`);
if (failures) process.exit(1);
console.log('Home/Map (BR-12B) e2e passed.');
process.exit(0);
