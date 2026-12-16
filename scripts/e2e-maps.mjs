#!/usr/bin/env node
// M1 Maps and Navigation: real-browser test of the nearby map and the restroom detail map/navigation (local mock only).
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { makeTempHome, mapsExportEnv } from './ux-detail-env.mjs';

const root = new URL('..', import.meta.url).pathname;
const MOCK_PORT = 54412;
const ANON = 'mock-anon-key-not-real';
const SHOTS = join(root, 'docs/evidence/m1');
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
let mode = 'ok'; // ok | error | empty | network
let tiles = 'ok'; // ok | fail | half (odd x columns fail) | hang (never answers) | halfhang (odd x columns never answer) | slow : what the mock tile server does
let sat = 'ok'; // ok | fail | hang : what the mock SATELLITE tile server does (a separate source from /tiles/)
const tileHits = [];
const satHits = [];
const requests = [];

// A flat 256x256 PNG built with zlib only (the same idea as scripts/qa-mock-server.mjs).
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
const flatPng = (w, h, rgb) => { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2]; } return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); };
const TILE = flatPng(256, 256, [221, 224, 229]);
const SAT_TILE = flatPng(256, 256, [196, 214, 188]);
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
  if (/^\/tiles\/\d+\/\d+\/\d+\.png$/.test(u.pathname)) {
    tileHits.push(u.pathname);
    if (tiles === 'hang' || (tiles === 'halfhang' && Number(u.pathname.split('/')[3]) % 2 === 1)) return; // never answers; the connection is dropped when the page or the test ends
    if (tiles === 'fail' || (tiles === 'half' && Number(u.pathname.split('/')[3]) % 2 === 1)) { res.writeHead(500, cors); return res.end(); }
    if (tiles === 'slow') await new Promise((r) => setTimeout(r, 3000));
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', ...cors }); return res.end(TILE);
  }
  if (/^\/sat\/\d+\/\d+\/\d+\.png$/.test(u.pathname)) {
    satHits.push(u.pathname);
    if (sat === 'hang') return; // never answers
    if (sat === 'fail') { res.writeHead(500, cors); return res.end(); }
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', ...cors }); return res.end(SAT_TILE);
  }
  return json(404, { msg: 'not mocked' });
});
await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));

// ---------------------------------------------------------------- build + serve the web app
// E2E_MAPS_REUSE_BUILD=<dir> reuses (and keeps) a previous export for quick local iteration; CI never sets it.
const reuse = process.env.E2E_MAPS_REUSE_BUILD;
const out = reuse && existsSync(join(reuse, 'index.html')) ? reuse : reuse ?? mkdtempSync(join(tmpdir(), 'open-stall-maps-'));
// Both exports run with an allowlisted environment and a disposable HOME (environment hygiene, not an OS sandbox): see mapsExportEnv in ux-detail-env.mjs.
const EXPORT_HOME = makeTempHome();
if (!existsSync(join(out, 'index.html'))) {
  execFileSync('npx', ['expo', 'export', '--clear', '--platform', 'web', '--output-dir', out], {
    cwd: join(root, 'apps/mobile'), stdio: 'inherit',
    env: mapsExportEnv(process.env, EXPORT_HOME, MOCK_PORT, ANON, 'complete'),
  });
}
// A second export whose satellite source is configured INCOMPLETELY (a URL with no attribution of its own): the app must offer no layer control and never request it.
const outIncomplete = mkdtempSync(join(tmpdir(), 'open-stall-maps-incomplete-'));
execFileSync('npx', ['expo', 'export', '--clear', '--platform', 'web', '--output-dir', outIncomplete], {
  cwd: join(root, 'apps/mobile'), stdio: 'inherit',
  env: mapsExportEnv(process.env, EXPORT_HOME, MOCK_PORT, ANON, 'incomplete'),
});
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.ttf': 'font/ttf' };
const app = createServer((req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  let f = join(out, p);
  if (!f.startsWith(out) || !existsSync(f) || statSync(f).isDirectory()) f = join(out, 'index.html');
  res.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f));
});
await new Promise((r) => app.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${app.address().port}`;
const appIncomplete = createServer((req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  let f = join(outIncomplete, p);
  if (!f.startsWith(outIncomplete) || !existsSync(f) || statSync(f).isDirectory()) f = join(outIncomplete, 'index.html');
  res.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f));
});
await new Promise((r) => appIncomplete.listen(0, '127.0.0.1', r));
const baseIncomplete = `http://127.0.0.1:${appIncomplete.address().port}`;
mkdirSync(SHOTS, { recursive: true });

// ---------------------------------------------------------------- harness
let failures = 0;
let passed = 0;
const external = [];
const check = (ok, name, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`); if (ok) passed++; else failures++; };
// SDK 58: expo-router commits the browser URL a moment AFTER the screen renders (about one frame), so an assertion that reads the URL right after click() raced it. Read it only once it has stopped changing (bounded; the assertions still compare the final URL).
const urlSettled = async (p, quietMs = 150, maxMs = 4000) => { const t0 = Date.now(); let last = p.url(); let since = Date.now(); while (Date.now() - t0 < maxMs) { await p.waitForTimeout(25); const u = p.url(); if (u !== last) { last = u; since = Date.now(); } else if (Date.now() - since >= quietMs) break; } return p.url(); };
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
  page.setDefaultTimeout(15000);
  return { ctx, page };
};
const text = (page, t) => page.getByText(t, { exact: false }).filter({ visible: true }).first().waitFor({ state: 'visible' }).then(() => true, () => false);
const button = (page, name) => page.getByRole('button', { name, exact: true });
/** BR-11A: the detail map sits in a closed "Travel mode and pin" disclosure; open it before looking at the map. */
const openMap = async (page) => { const b = button(page, 'Travel mode and pin'); await b.waitFor({ state: 'visible' }); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click(); };
// BR-12B: the closest match (List view) or the selected pin (Map view, phones) is the place card; the rest are rows.
const cardNames = (page) => page.locator('[data-testid="place-card"] [aria-level="3"], [role="listitem"] [role="heading"]').allInnerTexts();
/** BR-12B: a pin now SELECTS (the card below the map updates); the card then opens the profile. */
const openFromPin = async (page, pin) => { await pin.dispatchEvent('click'); await page.waitForTimeout(150); await page.locator('[data-testid="place-card"]').getByRole('link').first().click(); };
/** Tab until the focused element's accessible name includes `needle`. Returns whether it got there. */
async function tabTo(page, needle, max = 60) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    const n = await page.evaluate(() => { const el = document.activeElement; return el ? (el.getAttribute('aria-label') || (el.textContent || '').trim()) : ''; });
    if (n.includes(needle)) return true;
  }
  return false;
}
async function findNearest(page) {
  await page.goto(`${base}/`);
  await button(page, 'Find Nearest Restroom').click();
  return text(page, 'Cody Library Restroom');
}


const REGION = '[role="region"][aria-label^="Map"]';
/** What is on screen for the map, in CSS px. `inView` = the map's top is inside the first screen (no scrolling needed). */
const mapInfo = (page) => page.evaluate((sel) => {
  const r = document.querySelector(sel);
  if (!r) return { region: false };
  const rr = r.getBoundingClientRect();
  const imgs = [...r.querySelectorAll('img.leaflet-tile')];
  const loaded = imgs.filter((i) => i.complete && i.naturalWidth > 0);
  const wrap = r.parentElement;
  return { region: true, w: Math.round(rr.width), h: Math.round(rr.height), top: Math.round(rr.top), inView: rr.top >= 0 && rr.top < window.innerHeight - 100, leaflet: r.classList.contains('leaflet-container'), tilesLoaded: loaded.length,
    userDots: r.querySelectorAll(".leaflet-overlay-pane path:not(.leaflet-interactive)").length, pins: r.querySelectorAll('path.leaflet-interactive').length, status: wrap?.getAttribute('data-map-status') ?? null, attribution: !!r.querySelector('.leaflet-control-attribution'), overflowX: document.documentElement.scrollWidth > window.innerWidth + 1 };
}, REGION);
/** Wait (bounded) for the map to report a status. */
const mapStatus = async (page, want, maxMs = 8000) => { const t0 = Date.now(); let s = null; while (Date.now() - t0 < maxMs) { s = (await mapInfo(page)).status ?? null; if (s === want) return s; await page.waitForTimeout(100); } return s; };
const showMap = async (page) => { await page.getByRole('radio', { name: 'Map' }).click(); await page.locator(REGION).first().waitFor({ state: 'visible' }); };
const radioOn = (page, name) => page.getByRole('radio', { name }).getAttribute('aria-checked').catch(() => null);
const scaleText = (page, k) => page.evaluate((f) => {
  for (const el of document.querySelectorAll('body *')) {
    const c = getComputedStyle(el);
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) { el.style.fontSize = `${parseFloat(c.fontSize) * f}px`; if (c.lineHeight !== 'normal') el.style.lineHeight = `${parseFloat(c.lineHeight) * f}px`; }
  }
}, k);
const LIB = ROWS[0].id;
const coords = (u) => { const m = /destination=(-?\d+\.\d+),(-?\d+\.\d+)/.exec(u) ?? /daddr=(-?\d+\.\d+),(-?\d+\.\d+)/.exec(u); return m ? [m[1], m[2]] : null; };
/** Click Navigate and report the URL the app asked a new window to open (the test network blocks the real maps host). */
const clickNavigate = async (page, name) => {
  const before = external.length;
  const popupP = page.context().waitForEvent('page', { timeout: 4000 }).catch(() => null);
  await page.getByRole('button', { name }).click();
  const pp = await popupP; if (pp) { await pp.waitForLoadState('domcontentloaded').catch(() => {}); await pp.close().catch(() => {}); }
  await page.waitForTimeout(150);
  return external.slice(before).filter((u) => /maps\.apple\.com|google\.com\/maps/.test(u)).pop() ?? null;
};

try {
  for (const w of [390, 320]) { // cold phone launch: map one tap away, above the fold, with a truthful placeholder notice
    const { ctx, page } = await newPage({ width: w, height: 844 });
    await findNearest(page);
    check((await radioOn(page, 'List')) === 'true' && !(await mapInfo(page)).region, `${w}: cold launch opens the results list (the deliberate default), map not mounted`);
    await showMap(page);
    const st = await mapStatus(page, 'placeholder');
    const mi = await mapInfo(page);
    console.log(`INFO ${w}: map top ${mi.top}px of ${844}`);
    check(st === 'placeholder' && mi.leaflet && mi.inView && mi.top < 460 && mi.w >= w - 40 && mi.h >= 300, `${w}: Map shows a sized map in the first screen`, JSON.stringify(mi));
    check(mi.tilesLoaded > 0 && mi.pins >= 4 && mi.attribution, `${w}: tiles loaded, 4 restroom pins, attribution kept`, JSON.stringify(mi));
    check(await text(page, 'QA placeholder map'), `${w}: flat QA tiles are called a placeholder, not left looking broken`);
    check(!mi.overflowX, `${w}: no horizontal scroll with the map`);
    if (w === 390) await page.screenshot({ path: join(SHOTS, '390-map-placeholder.png') }); else await page.screenshot({ path: join(SHOTS, '320-map-placeholder.png') });
    await ctx.close();
  }
  { // resize: phone → desktop → phone, and desktop → phone
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    await findNearest(page); await showMap(page); await mapStatus(page, 'placeholder');
    await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(700);
    let mi = await mapInfo(page);
    check(mi.region && mi.leaflet && mi.w > 500 && mi.tilesLoaded > 0, '390→1280: the map fills the wide layout and reloads tiles for its new size', JSON.stringify(mi));
    await page.screenshot({ path: join(SHOTS, '1280-map.png') });
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(700);
    mi = await mapInfo(page);
    check(mi.region && mi.w <= 390 && mi.w >= 340 && mi.tilesLoaded > 0 && !mi.overflowX, '1280→390: back on a phone the map is resized to the phone, not left wide or blank', JSON.stringify(mi));
    await ctx.close();
    const b = await newPage({ width: 1280, height: 800 });
    await findNearest(b.page); await mapStatus(b.page, 'placeholder');
    check((await mapInfo(b.page)).region, '1280 cold: the map is beside the list');
    await b.page.setViewportSize({ width: 390, height: 844 }); await b.page.waitForTimeout(700);
    check((await radioOn(b.page, 'List')) !== null, '1280→390: the List/Map switch appears');
    await showMap(b.page); await mapStatus(b.page, 'placeholder');
    mi = await mapInfo(b.page);
    check(mi.region && mi.tilesLoaded > 0 && mi.w <= 390 && mi.inView, '1280→390 then Map: shows a phone-sized map above the fold', JSON.stringify(mi));
    await b.ctx.close();
  }
  { // both controls, repeated toggles, keyboard, back/filter preservation
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    await findNearest(page);
    check(await page.getByRole('button', { name: 'Show map' }).count() === 0 && await page.getByRole('radio', { name: 'Map' }).count() === 1, 'the single List | Map control is offered on a phone (no duplicate Map shortcut)');
    await page.getByRole('radio', { name: 'Map' }).click(); await mapStatus(page, 'placeholder');
    check((await radioOn(page, 'Map')) === 'true' && (await mapInfo(page)).region, 'List | Map: Map switches to the map');
    await page.getByRole('radio', { name: 'List' }).click();
    check((await radioOn(page, 'List')) === 'true' && !(await mapInfo(page)).region && (await cardNames(page)).length === 4, 'List | Map: List returns to the 4 results');
    let ok = true; let last = null;
    for (let i = 0; i < 6; i++) {
      await showMap(page); const s = await mapStatus(page, 'placeholder'); const mi = await mapInfo(page);
      await page.getByRole('radio', { name: 'List' }).click(); await page.waitForTimeout(80);
      const listOk = (await cardNames(page)).length === 4 && !(await mapInfo(page)).region;
      if (s !== 'placeholder' || mi.tilesLoaded === 0 || mi.pins < 4 || !listOk) { ok = false; last = { i, s, mi, listOk }; break; }
    }
    check(ok, '6 repeated List↔Map toggles: the map is rebuilt, sized and loaded every time and the list returns intact', JSON.stringify(last));
    await page.getByRole('radio', { name: 'Map' }).focus(); await page.keyboard.press('ArrowLeft');
    check((await radioOn(page, 'List')) === 'true', 'keyboard: arrow keys move between List and Map');
    await page.keyboard.press('ArrowRight'); await mapStatus(page, 'placeholder');
    check((await radioOn(page, 'Map')) === 'true' && (await mapInfo(page)).region, 'keyboard: ArrowRight lands on Map and shows it');
    const nm = await page.locator(REGION).first().getAttribute('aria-label');
    check(/Map of nearby restrooms/.test(nm ?? ''), 'the map region has an accessible name that points to the list', nm ?? '');
    // open a restroom from the map, come back: still on the map, same results
    await openFromPin(page, page.locator(`${REGION} path.leaflet-interactive`).first());
    await page.waitForURL(/\/location\//, { timeout: 5000 }).catch(() => {});
    await urlSettled(page);
    check(/\/location\//.test(page.url()), 'a map pin selects that restroom and its card opens it');
    await page.goBack(); await urlSettled(page); await mapStatus(page, 'placeholder');
    check((await radioOn(page, 'Map')) === 'true' && (await mapInfo(page)).region, 'Back from a restroom returns to the map view');
    await ctx.close();
  }
  { // tile failure, offline, recovery
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    tiles = 'fail';
    await findNearest(page); await showMap(page);
    const st = await mapStatus(page, 'tile-error');
    check(st === 'tile-error' && await text(page, 'The map pictures couldn’t load.'), 'failed tiles: the map says the pictures couldn’t load (not the placeholder message)', String(st));
    check((await mapInfo(page)).pins >= 4, 'failed tiles: the restroom pins are still drawn');
    await page.screenshot({ path: join(SHOTS, '390-map-tile-failure.png') });
    check(await button(page, 'Try again').count() === 1 && await button(page, 'Show results list').count() === 1, 'failed tiles: Try again and Show results list are offered');
    tiles = 'ok';
    await button(page, 'Try again').click();
    check(await mapStatus(page, 'placeholder') === 'placeholder' && (await mapInfo(page)).tilesLoaded > 0, 'Try again recovers when the tiles come back');
    tiles = 'fail';
    await page.getByRole('radio', { name: 'List' }).click(); await showMap(page); await mapStatus(page, 'tile-error');
    await button(page, 'Show results list').click();
    check((await radioOn(page, 'List')) === 'true' && (await cardNames(page)).length === 4, 'Show results list switches to the same 4 restrooms');
    await showMap(page); await mapStatus(page, 'tile-error');
    await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('offline'))).catch(() => {});
    check(await mapStatus(page, 'offline') === 'offline' && await text(page, 'You’re offline.'), 'offline: the map says so, with Try again and the list');
    await page.screenshot({ path: join(SHOTS, '390-map-offline.png') });
    await ctx.setOffline(false); tiles = 'ok'; await page.evaluate(() => window.dispatchEvent(new Event('online'))).catch(() => {});
    await button(page, 'Try again').click();
    check(await mapStatus(page, 'placeholder') === 'placeholder', 'back online: Try again restores the map');
    await ctx.close();
    tiles = 'ok';
  }
  { // the current view decides, not what loaded earlier (Work's reproduced sequences)
    // Leaflet ignores a zoom click while its zoom animation runs, so let each one finish before the next.
    const zoomIn = async (page) => { await page.locator('.leaflet-control-zoom-in').click(); await page.waitForTimeout(700); };
    const zoomOut = async (page) => { await page.locator('.leaflet-control-zoom-out').click(); await page.waitForTimeout(700); };
    const noticeFont = (page) => page.locator('[data-map-notice]').first().evaluate((e) => getComputedStyle(e).fontFamily);
    // 1) mixed from the start: some tiles load, some fail
    const m = await newPage({ width: 390, height: 844 });
    tiles = 'half';
    await findNearest(m.page); await showMap(m.page);
    check(await mapStatus(m.page, 'partial') === 'partial' && (await mapInfo(m.page)).tilesLoaded > 0, 'mixed tiles: some pictures loaded, some failed, and the map says some are missing (not "placeholder")');
    check(await text(m.page, 'Some map pictures are missing.') && await button(m.page, 'Try again').count() === 1 && await button(m.page, 'Show results list').count() === 1, 'mixed tiles: the notice offers Try again and Show results list');
    const font = await noticeFont(m.page);
    check(/apple-system|Segoe|Roboto|Helvetica|Arial/.test(font) && !/serif\s*$/.test(font.replace(/sans-serif/g, '')), 'the notice uses the app’s sans-serif system font, not a serif default', font);
    await m.page.screenshot({ path: join(SHOTS, '390-map-partial.png') });
    tiles = 'ok'; await button(m.page, 'Try again').click();
    check(await mapStatus(m.page, 'placeholder') === 'placeholder' && await m.page.locator('[data-map-notice="partial"]').count() === 0, 'mixed tiles: Try again with working tiles clears the warning');
    // 2) success first, then a zoom whose tiles all fail: the earlier tiles must not hide it; then recovery without a latch
    check((await mapInfo(m.page)).tilesLoaded > 0, 'earlier success: tiles are on screen');
    tiles = 'fail'; await zoomIn(m.page);
    check(await mapStatus(m.page, 'tile-error') === 'tile-error' && await text(m.page, 'The map pictures couldn’t load.'), 'success, then a zoom whose tiles fail: reported as a failure although earlier tiles loaded');
    await m.page.screenshot({ path: join(SHOTS, '390-map-failure-after-success.png') });
    tiles = 'ok'; await zoomOut(m.page);
    const rec = await mapStatus(m.page, 'placeholder');
    check(rec === 'placeholder' && await m.page.locator('[data-map-notice]').filter({ hasText: 'couldn’t load' }).count() === 0, 'recovery: moving to a view whose tiles load clears the old failure (no latch)', JSON.stringify({ rec, info: await mapInfo(m.page), hits: tileHits.slice(-8), tiles, tilesDom: await m.page.evaluate(() => [...document.querySelectorAll('img.leaflet-tile')].map((i) => `${i.src.split('/tiles/')[1]}:${i.complete ? (i.naturalWidth ? 'ok' : 'bad') : 'pending'}:${i.className.includes('loaded') ? 'L' : '-'}`)) }));
    // 3) cached tiles on screen, then offline, then a zoom that needs new tiles
    await m.ctx.setOffline(true); await m.page.evaluate(() => window.dispatchEvent(new Event('offline')));
    check(await mapStatus(m.page, 'placeholder') === 'placeholder', 'offline with the whole current view already loaded: no warning');
    await zoomIn(m.page);
    check(await mapStatus(m.page, 'offline') === 'offline' && await text(m.page, 'You’re offline.'), 'cached earlier tiles, offline, new view missing tiles: says offline');
    await m.ctx.setOffline(false); await m.page.evaluate(() => window.dispatchEvent(new Event('online'))); await button(m.page, 'Try again').click();
    check(await mapStatus(m.page, 'placeholder') === 'placeholder', 'back online: Try again recovers');
    await m.ctx.close();
    tiles = 'ok';
    // 5) tiles that never answer (hung), judged by their own age
    const hg = await newPage({ width: 390, height: 844 });
    tiles = 'ok';
    await findNearest(hg.page); await showMap(hg.page);
    check(await mapStatus(hg.page, 'placeholder') === 'placeholder', 'hung tiles: starts from a loaded map');
    tiles = 'hang'; await zoomIn(hg.page);
    check(await mapStatus(hg.page, 'loading', 3000) === 'loading' && await text(hg.page, 'Loading the map…'), 'success, then a wholly pending view: the old "ready/placeholder" is replaced by Loading the map… (not kept)');
    check(await mapStatus(hg.page, 'tile-error', 14000) === 'tile-error' && await text(hg.page, 'The map pictures couldn’t load.'), 'tiles that never answer are reported as failed after the time limit');
    tiles = 'ok'; await zoomOut(hg.page);
    check(await mapStatus(hg.page, 'placeholder') === 'placeholder', 'moving away from the hung view recovers');
    await hg.ctx.close();
    const hh = await newPage({ width: 390, height: 844 });
    tiles = 'halfhang';
    await findNearest(hh.page); await showMap(hh.page);
    check((await mapInfo(hh.page)).tilesLoaded > 0, 'some tiles answer while others hang');
    check(await mapStatus(hh.page, 'partial', 14000) === 'partial' && await text(hh.page, 'Some map pictures are missing.'), 'another hung visible tile makes the map partial even though other tiles finished (no clearing by unrelated completion)');
    await hh.page.waitForTimeout(1500);
    check((await mapInfo(hh.page)).status === 'partial', 'the hung tile stays visible to status');
    await hh.page.screenshot({ path: join(SHOTS, '390-map-hung-partial.png') });
    tiles = 'ok'; await button(hh.page, 'Try again').click();
    check(await mapStatus(hh.page, 'placeholder') === 'placeholder', 'hung tiles: Try again recovers once they answer');
    await hh.ctx.close();
    tiles = 'ok';
    // 4) the QA copy never calls test data real
    const c = await newPage({ width: 390, height: 844 });
    await findNearest(c.page); await showMap(c.page); await mapStatus(c.page, 'placeholder');
    const note = await c.page.locator('[data-map-notice="placeholder"]').innerText();
    check(/test build/i.test(note) && /test data/i.test(note) && !/real restroom/i.test(note), 'QA placeholder notice says test data, not real restroom locations', note);
    await c.ctx.close();
  }
  { // detail: inline map preview with and without location, one Navigate action, dispatch per platform
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    await findNearest(page);
    await page.getByRole('link', { name: /^Cody Library Restroom\./ }).first().click(); await urlSettled(page); await openMap(page);
    await page.getByRole('region', { name: /Map showing where Cody Library Restroom is/ }).waitFor({ state: 'visible' });
    await mapStatus(page, 'placeholder');
    const mi = await mapInfo(page);
    check(mi.leaflet && mi.tilesLoaded > 0 && mi.pins === 1 && mi.userDots === 1 && mi.attribution, 'detail: inline map centered on the restroom shows its pin and my position, with attribution', JSON.stringify(mi));
    check(await text(page, 'Route distance and time unavailable'), 'detail with no routing server explains missing estimates');
    check(await page.getByRole('button', { name: /^Navigate/ }).count() === 1, 'detail: exactly one Navigate action');
    check(await page.getByRole('button', { name: 'Navigate in Google Maps' }).count() === 1, 'detail: desktop/Android browsers get Google Maps');
    await page.screenshot({ path: join(SHOTS, '390-detail-map.png'), fullPage: false });
    for (const [mode, travel] of [['Walk', 'walking'], ['Bike', 'bicycling'], ['Drive', 'driving']]) {
      await page.getByRole('radio', { name: mode }).click();
      const u = await clickNavigate(page, 'Navigate in Google Maps');
      check(!!u && u.includes(`travelmode=${travel}`) && !/origin=/.test(u) && coords(u)?.[0] === '44.5273' && !u.includes('44.5263'), `Google ${mode}: destination + mode only, no origin`, String(u));
    }
    await ctx.close();
    // without a location: no permission request, truthful fallback, map still works
    const n = await newPage({ width: 390, height: 844, geolocation: false });
    await n.page.goto(`${base}/location/${LIB}`); await openMap(n.page);
    await n.page.getByRole('region', { name: /Map showing where Cody Library Restroom is/ }).waitFor({ state: 'visible' });
    await mapStatus(n.page, 'placeholder');
    const ni = await mapInfo(n.page);
    check(ni.leaflet && ni.tilesLoaded > 0 && ni.pins === 1 && ni.userDots === 0, 'detail without location: map and the restroom pin only', JSON.stringify(ni));
    check(await text(n.page, 'Distance isn’t shown because your location isn’t shared'), 'detail without location: says why there is no distance');
    check(await n.page.getByRole('button', { name: /^Navigate/ }).count() === 1, 'detail without location: Navigate still available');
    await n.ctx.close();
    // denied location (permission present but the browser refuses)
    const d = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: [] });
    await d.route('**/*', (r) => { const h = new URL(r.request().url()).hostname; return h === '127.0.0.1' ? r.continue() : r.abort(); });
    const dp = await d.newPage(); dp.setDefaultTimeout(15000);
    await dp.goto(`${base}/location/${LIB}`); await openMap(dp);
    await dp.getByRole('region', { name: /Map showing where/ }).waitFor({ state: 'visible' });
    check(await dp.getByText('Distance isn’t shown because your location isn’t shared', { exact: false }).count() >= 1, 'denied location: same truthful fallback, no crash');
    await d.close();
    // iPhone browser: Apple Maps, with the cycling note
    const ios = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0 Mobile/15E148 Safari/604.1', permissions: ['geolocation'], geolocation: HERE });
    await ios.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.hostname === '127.0.0.1') return r.continue(); external.push(u.href); return r.abort(); });
    const ip = await ios.newPage(); ip.setDefaultTimeout(15000);
    await ip.goto(`${base}/location/${LIB}`); await openMap(ip);
    await ip.getByRole('button', { name: 'Navigate in Apple Maps' }).waitFor({ state: 'visible' });
    const w = await clickNavigate(ip, 'Navigate in Apple Maps');
    check(!!w && /^https:\/\/maps\.apple\.com\/\?daddr=44\.5273,-109\.0565&dirflg=/.test(w) && !/saddr/.test(w), 'iPhone browser: Apple Maps link with destination only', String(w));
    await ip.getByRole('radio', { name: 'Bike' }).click();
    check(await ip.getByText('Apple Maps will show walking directions for a bike trip.', { exact: true }).count() === 1, 'iPhone + Bike: the walking substitution is stated before navigating');
    const bu = await clickNavigate(ip, 'Navigate in Apple Maps');
    check(!!bu && bu.includes('dirflg=w'), 'iPhone + Bike: walking directions are what is requested', String(bu));
    await ios.close();
    // rejected launch, case 1: window.open throws
    const r = await newPage({ width: 390, height: 844 });
    await r.page.addInitScript(() => { window.open = () => { throw new Error('blocked'); }; });
    await r.page.goto(`${base}/location/${LIB}`); await openMap(r.page);
    await r.page.getByRole('button', { name: 'Navigate in Google Maps' }).click();
    check(await r.page.getByRole('alert').filter({ hasText: 'Directions didn’t open' }).count() === 1 && await r.page.getByText('We couldn’t open Google Maps.', { exact: false }).count() >= 1, 'rejected launch: says directions did not open and names the app');
    check(await r.page.getByRole('button', { name: 'Open the Google Maps link' }).count() === 1, 'rejected launch: offers the Google Maps web link (worded as a link, not as a forced browser)');
    await r.ctx.close();
    // case 2: a pop-up blocker refuses (window.open returns null). The fallback is refused too: the error must STAY, with the link to copy.
    const q = await newPage({ width: 390, height: 844 });
    await q.page.addInitScript(() => { window.__open = window.open.bind(window); window.__refuse = true; window.open = (...a) => (window.__refuse ? null : window.__open(...a)); });
    await q.page.goto(`${base}/location/${LIB}`); await openMap(q.page);
    await q.page.getByRole('button', { name: 'Navigate in Google Maps' }).click();
    await q.page.getByRole('alert').filter({ hasText: 'Directions didn’t open' }).waitFor({ state: 'visible' });
    await q.page.screenshot({ path: join(SHOTS, '390-navigate-rejected.png') });
    await q.page.getByRole('button', { name: 'Open the Google Maps link' }).click();
    const failed2 = q.page.getByRole('alert').filter({ hasText: 'The directions link didn’t open either' });
    await failed2.waitFor({ state: 'visible' });
    const shown = await q.page.getByText(/^https:\/\/www\.google\.com\/maps\/dir\//).first().textContent();
    check(await failed2.count() === 1 && /destination=44\.5273,-109\.0565&travelmode=/.test(shown ?? '') && !/origin=|44\.5263/.test(shown ?? ''), 'fallback also refused: the error stays, announced, with the destination-only link shown to copy', String(shown));
    await q.page.screenshot({ path: join(SHOTS, '390-navigate-fallback-failed.png') });
    check(await q.page.getByRole('button', { name: 'Try the link again' }).count() === 1 && await q.page.getByRole('button', { name: 'Dismiss' }).count() === 1, 'fallback also refused: Try the link again and Dismiss are offered');
    await q.page.getByRole('button', { name: 'Try the link again' }).click(); await q.page.waitForTimeout(200);
    check(await failed2.count() === 1, 'a second refusal keeps the error (no silent retry, no dismissal)');
    await q.page.evaluate(() => { window.__refuse = false; });
    const before = external.length;
    const popupP = q.page.context().waitForEvent('page', { timeout: 4000 }).catch(() => null);
    await q.page.getByRole('button', { name: 'Try the link again' }).click();
    const pp2 = await popupP; if (pp2) { await pp2.waitForLoadState('domcontentloaded').catch(() => {}); await pp2.close().catch(() => {}); }
    await q.page.waitForTimeout(200);
    check(external.slice(before).some((u) => /google\.com\/maps\/dir/.test(u)) && await q.page.getByRole('alert').filter({ hasText: 'didn’t open' }).count() === 0, 'fallback success: the link opens and only then is the notice dismissed');
    await q.ctx.close();
  }
  { // keyboard order, focus visible and 200% text on the detail screen
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    await page.goto(`${base}/location/${LIB}`);
    await button(page, 'Navigate in Google Maps').waitFor({ state: 'visible' }); // BR-11A: Navigate sits above the closed map disclosure, so Tab from the top reaches it first
    const reached = await tabTo(page, 'Navigate in Google Maps', 80);
    const ring = await page.evaluate(() => { const e = document.activeElement; const c = e ? getComputedStyle(e) : null; return !!c && (c.outlineStyle !== 'none' || c.boxShadow !== 'none'); });
    check(reached && ring, 'keyboard: Tab reaches Navigate and it shows a focus indicator');
    await scaleText(page, 2); await page.waitForTimeout(400);
    const nb = await page.getByRole('button', { name: 'Navigate in Google Maps' }).boundingBox();
    const ov = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!!nb && nb.width > 100 && !ov, '200% text: Navigate is still reachable and nothing scrolls sideways', JSON.stringify({ nb, ov }));
    await page.screenshot({ path: join(SHOTS, '390-detail-text200.png') });
    await ctx.close();
    const t = await newPage({ width: 390, height: 844 });
    tiles = 'fail';
    await findNearest(t.page); await showMap(t.page); await mapStatus(t.page, 'tile-error');
    await scaleText(t.page, 2); await t.page.waitForTimeout(400);
    const tb = await button(t.page, 'Try again').boundingBox(); const tov = await t.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!!tb && !tov, '200% text: the map failure notice and its buttons stay usable', JSON.stringify({ tb, tov }));
    await t.ctx.close(); tiles = 'ok';
  }
  // ---------------------------------------------------------------- OS-BETA-MAP-LAYERS-01 (BR-4): optional Street / Satellite layers
  const layerState = (page) => page.evaluate((sel) => {
    const r = document.querySelector(sel);
    const wrap = r?.parentElement;
    const ok = [...(r?.querySelectorAll('img.leaflet-tile') ?? [])].filter((i) => i.complete && i.naturalWidth > 0).map((i) => new URL(i.src).pathname);
    const all = [...(r?.querySelectorAll('img.leaflet-tile') ?? [])].map((i) => new URL(i.src).pathname);
    const attr = r?.querySelector('.leaflet-control-attribution');
    const ab = attr?.getBoundingClientRect();
    const pressed = (n) => document.querySelector(`[data-map-layer-option="${n}"]`)?.getAttribute('aria-pressed') ?? null;
    return {
      layer: wrap?.getAttribute('data-map-layer') ?? null, status: wrap?.getAttribute('data-map-status') ?? null,
      satLoaded: ok.filter((x) => x.startsWith('/sat/')).length, streetLoaded: ok.filter((x) => x.startsWith('/tiles/')).length,
      satPresent: all.filter((x) => x.startsWith('/sat/')).length, streetPresent: all.filter((x) => x.startsWith('/tiles/')).length,
      zooms: [...new Set(ok.map((x) => x.split('/')[2]))], attribution: attr?.textContent ?? '', attrVisible: !!ab && ab.width > 0 && ab.height > 0 && ab.right <= window.innerWidth + 1 && ab.left >= -1,
      street: pressed('street'), satellite: pressed('satellite'), sentinel: r?.dataset.sentinel ?? null, overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      pin: (() => { const p = r?.querySelector('path.leaflet-interactive')?.getBoundingClientRect(); return p ? [Math.round(p.left), Math.round(p.top)] : null; })(),
    };
  }, REGION);
  const layerBtn = (page, name) => page.getByRole('button', { name, exact: true });
  // Waits for the layer AND status; for a working layer ('placeholder') also for its own tiles to be on screen, so the checks read a settled view.
  const waitLayer = async (page, layer, status, maxMs = 8000) => { const t0 = Date.now(); let st; while (Date.now() - t0 < maxMs) { st = await layerState(page); if (st.layer === layer && st.status === status && (status !== 'placeholder' || (layer === 'satellite' ? st.satLoaded : st.streetLoaded) > 0)) return st; await page.waitForTimeout(100); } return st; };
  const zoomClick = async (page, dir) => { await page.locator(`.leaflet-control-zoom-${dir}`).click(); await page.waitForTimeout(700); };
  const hitsBefore = () => ({ s: satHits.length, t: tileHits.length });

  { // no dead toggle: a satellite source configured without its OWN attribution is not offered, and is never requested
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    const before = hitsBefore();
    await page.goto(`${baseIncomplete}/`); await button(page, 'Find Nearest Restroom').click(); await text(page, 'Cody Library Restroom'); await showMap(page); await mapStatus(page, 'placeholder');
    check(await page.getByRole('group', { name: 'Map layer' }).count() === 0 && await layerBtn(page, 'Satellite').count() === 0 && await layerBtn(page, 'Street').count() === 0, 'incomplete satellite configuration (no attribution): no layer control is shown');
    const st = await layerState(page);
    check(st.layer === 'street' && st.streetLoaded > 0 && satHits.length === before.s, 'incomplete satellite configuration: the map stays street-only and nothing requests the satellite source', JSON.stringify({ st, sat: satHits.length - before.s }));
    await ctx.close();
  }

  { // the control, the labelled imagery and the attribution on a phone
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    const before = hitsBefore();
    await findNearest(page); await showMap(page); await mapStatus(page, 'placeholder');
    check(await page.getByRole('group', { name: 'Map layer' }).count() === 1, 'layers: a labelled "Map layer" group is offered when a complete satellite source exists');
    const bs = await layerBtn(page, 'Street').boundingBox(); const bt = await layerBtn(page, 'Satellite').boundingBox();
    check(!!bs && !!bt && bs.height >= 44 && bt.height >= 44 && bs.width >= 44 && bt.width >= 44, 'layers: both buttons have 44px hit areas', JSON.stringify({ bs, bt }));
    let st = await layerState(page);
    check(st.layer === 'street' && st.street === 'true' && st.satellite === 'false' && st.streetLoaded > 0, 'layers: Street is the default and is marked selected', JSON.stringify(st));
    check(satHits.length === before.s, 'layers: the satellite source is not requested until Satellite is chosen');
    check(st.attribution.includes('QA mock tiles') && !st.attribution.includes('satellite') && st.attrVisible, 'layers: Street shows ITS attribution, visibly', st.attribution);
    await page.screenshot({ path: join(SHOTS, '390-map-layer-street.png') });
    // keep a sentinel on the Leaflet container: a rebuild would drop it, so it proves the same map (view, markers, selection) stayed
    await page.evaluate((sel) => { document.querySelector(sel).dataset.sentinel = 'same-map'; }, REGION);
    await zoomClick(page, 'in'); await zoomClick(page, 'in');
    const pin0 = (await layerState(page)).pin;
    await layerBtn(page, 'Satellite').click();
    st = await waitLayer(page, 'satellite', 'placeholder');
    check(st.layer === 'satellite' && st.status === 'placeholder' && st.satLoaded > 0 && st.streetPresent === 0 && st.satellite === 'true' && st.street === 'false', 'layers: choosing Satellite shows the satellite tiles only, marks it selected, and calls the QA tiles a placeholder', JSON.stringify(st));
    check(st.attribution.includes('QA mock satellite imagery') && !st.attribution.includes('QA mock tiles') && st.attrVisible, 'layers: the visible attribution now matches the ACTIVE (satellite) layer', st.attribution);
    check(st.sentinel === 'same-map' && JSON.stringify(st.pin) === JSON.stringify(pin0) && (await mapInfo(page)).pins >= 4, 'layers: the same map is kept on a switch (view, zoom and the restroom pins unchanged)', JSON.stringify({ pin0, pin: st.pin, s: st.sentinel }));
    check(await text(page, 'QA placeholder map'), 'layers: the satellite QA tiles are labelled as a placeholder, not presented as real imagery');
    await page.screenshot({ path: join(SHOTS, '390-map-layer-satellite.png') });
    await layerBtn(page, 'Street').click();
    st = await waitLayer(page, 'street', 'placeholder');
    check(st.streetLoaded > 0 && st.satPresent === 0 && st.attribution.includes('QA mock tiles') && st.sentinel === 'same-map' && JSON.stringify(st.pin) === JSON.stringify(pin0), 'layers: switching back restores street, its attribution and the same view', JSON.stringify(st));
    await ctx.close();
  }

  { // zoom: the selected layer's maximum is respected and the view is otherwise kept
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    await findNearest(page); await showMap(page); await mapStatus(page, 'placeholder');
    for (let i = 0; i < 19 && !(await page.locator('.leaflet-control-zoom-in.leaflet-disabled').count()); i++) await zoomClick(page, 'in'); // fitted zoom depends on the marker bounds
    let st = await layerState(page);
    check(st.zooms.join() === '19', 'zoom: street reaches 19', JSON.stringify(st.zooms));
    await layerBtn(page, 'Satellite').click();
    st = await waitLayer(page, 'satellite', 'placeholder');
    check(st.zooms.join() === '18', 'zoom: Satellite supports 18, so the view comes down to 18 and no tile beyond it is requested', JSON.stringify(st.zooms));
    check(satHits.every((h) => Number(h.split('/')[2]) <= 18), 'zoom: no satellite tile above its configured maximum was requested');
    let zoomDisabled = false; // Leaflet updates the control when its zoom animation ends, so allow that moment
    for (let i = 0; i < 20 && !zoomDisabled; i++) { zoomDisabled = (await page.locator('.leaflet-control-zoom-in.leaflet-disabled').count()) === 1; if (!zoomDisabled) await page.waitForTimeout(150); }
    check(zoomDisabled, 'zoom: the zoom-in control is disabled at the satellite maximum');
    await layerBtn(page, 'Street').click();
    st = await waitLayer(page, 'street', 'placeholder');
    check(st.zooms.join() === '18', 'zoom: back on Street the view stays at 18 (not reset)', JSON.stringify(st.zooms));
    await ctx.close();
  }

  { // keyboard operation, selection kept across List/Map, and the choice survives leaving the map
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    await findNearest(page); await showMap(page); await mapStatus(page, 'placeholder');
    check(await tabTo(page, 'Satellite'), 'keyboard: Tab reaches the Satellite button');
    await page.keyboard.press('Enter');
    let st = await waitLayer(page, 'satellite', 'placeholder');
    check(st.layer === 'satellite', 'keyboard: Enter on Satellite switches the layer', JSON.stringify(st));
    check(await page.evaluate(() => document.activeElement?.getAttribute('data-map-layer-option')) === 'satellite', 'keyboard: focus stays on the button that was used');
    await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Space');
    st = await waitLayer(page, 'street', 'placeholder');
    check(st.layer === 'street', 'keyboard: Space on Street switches back', JSON.stringify(st));
    await layerBtn(page, 'Satellite').click(); await waitLayer(page, 'satellite', 'placeholder');
    await page.getByRole('radio', { name: 'List' }).click(); await showMap(page);
    st = await waitLayer(page, 'satellite', 'placeholder');
    check(st.layer === 'satellite' && st.satellite === 'true', 'the chosen layer survives List/Map switching (not silently reset to street)', JSON.stringify(st));
    await openFromPin(page, page.locator(`${REGION} path.leaflet-interactive`).first());
    await urlSettled(page);
    check(/\/location\//.test(page.url()), 'a pin on the satellite layer still selects its restroom and the card opens it');
    await ctx.close();
  }

  { // choosing the layer that is ALREADY selected is a true no-op (mouse and keyboard), on a settled success and on a failure
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    await findNearest(page); await showMap(page); await mapStatus(page, 'placeholder');
    await page.evaluate((sel) => { document.querySelector(sel).dataset.sentinel = 'same-map'; }, REGION);
    for (const [name, key, layerName] of [['Street', 'street', 'street'], ['Satellite', 'satellite', 'satellite']]) {
      if (layerName === 'satellite') { await layerBtn(page, 'Satellite').click(); await waitLayer(page, 'satellite', 'placeholder'); }
      const before = await layerState(page);
      await layerBtn(page, name).click(); // mouse
      await layerBtn(page, name).focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Space'); // keyboard
      await page.waitForTimeout(11500); // past the 10 s tile limit, without panning
      const after = await layerState(page);
      check(after.layer === layerName && after.status === 'placeholder' && (key === 'street' ? after.streetLoaded > 0 : after.satLoaded > 0) && after.sentinel === 'same-map' && JSON.stringify(after.pin) === JSON.stringify(before.pin) && after.attribution === before.attribution && after.attrVisible && (await mapInfo(page)).pins >= 4 && await page.locator('[data-map-notice]').filter({ hasText: 'Loading' }).count() === 0, `re-selecting the shown ${name} layer (click, Enter, Space) keeps a settled map exactly as it was, even after the tile limit`, JSON.stringify({ before, after }));
    }
    await ctx.close();
  }
  { // re-selecting the shown layer on a FAILING layer keeps the failure, its Try again and the list, and the matching attribution
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    tiles = 'fail';
    await findNearest(page); await showMap(page);
    let st = await waitLayer(page, 'street', 'tile-error');
    check(st.status === 'tile-error', 'failing street: the failure is shown first', JSON.stringify(st));
    await layerBtn(page, 'Street').click(); await layerBtn(page, 'Street').focus(); await page.keyboard.press('Enter');
    await page.waitForTimeout(11500);
    st = await layerState(page);
    check(st.layer === 'street' && st.status === 'tile-error' && await button(page, 'Try again').count() === 1 && await button(page, 'Show results list').count() === 1 && st.attribution.includes('QA mock tiles'), 're-selecting the shown Street on a failing map keeps the failure notice, Try again and the list', JSON.stringify(st));
    sat = 'fail';
    await layerBtn(page, 'Satellite').click();
    st = await waitLayer(page, 'satellite', 'tile-error');
    check(st.status === 'tile-error', 'failing satellite: the failure is shown', JSON.stringify(st));
    await layerBtn(page, 'Satellite').click(); await layerBtn(page, 'Satellite').focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Space');
    await page.waitForTimeout(11500);
    st = await layerState(page);
    check(st.layer === 'satellite' && st.status === 'tile-error' && await button(page, 'Try again').count() === 1 && await button(page, 'Show results list').count() === 1 && st.attribution.includes('QA mock satellite imagery') && !st.attribution.includes('QA mock tiles'), 're-selecting the shown Satellite on a failing map keeps the failure, Try again, the list and the satellite attribution', JSON.stringify(st));
    sat = 'ok'; tiles = 'ok';
    await button(page, 'Try again').click();
    st = await waitLayer(page, 'satellite', 'placeholder');
    check(st.layer === 'satellite' && st.satLoaded > 0, 'Try again after the re-selections still works on the selected layer', JSON.stringify(st));
    await ctx.close();
  }

  for (const w of [390, 320]) { // narrow layouts, 200% text
    const { ctx, page } = await newPage({ width: w, height: 800 });
    await findNearest(page); await showMap(page); await mapStatus(page, 'placeholder');
    await layerBtn(page, 'Satellite').click(); await waitLayer(page, 'satellite', 'placeholder');
    const st = await layerState(page);
    const gb = await page.getByRole('group', { name: 'Map layer' }).boundingBox();
    check(!st.overflowX && st.attrVisible && !!gb && gb.x >= 0 && gb.x + gb.width <= w + 1, `${w}: layer control and active attribution fit without sideways scrolling`, JSON.stringify({ st, gb }));
    await scaleText(page, 2); await page.waitForTimeout(500);
    const st2 = await layerState(page); const b2 = await layerBtn(page, 'Satellite').boundingBox();
    check(!st2.overflowX && !!b2 && b2.x >= 0 && b2.x + b2.width <= w + 1, `${w}: at 200% text the controls still fit and nothing scrolls sideways`, JSON.stringify({ st2, b2 }));
    if (w === 390) await page.screenshot({ path: join(SHOTS, '390-map-layer-text200.png') });
    await ctx.close();
  }

  { // a failing, partial or hung new layer is never hidden by the old one, and recovery has no latch
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    await findNearest(page); await showMap(page); await mapStatus(page, 'placeholder');
    check((await layerState(page)).streetLoaded > 0, 'failing layer: street has loaded tiles on screen first');
    sat = 'fail';
    await layerBtn(page, 'Satellite').click();
    let st = await waitLayer(page, 'satellite', 'tile-error');
    check(st.status === 'tile-error' && await text(page, 'The map pictures couldn’t load.'), 'failing layer: the loaded street tiles do NOT hide a failing satellite layer', JSON.stringify(st));
    check(await button(page, 'Try again').count() === 1 && await button(page, 'Show results list').count() === 1 && (await mapInfo(page)).pins >= 4, 'failing layer: Try again and the list are offered and the pins stay');
    await page.screenshot({ path: join(SHOTS, '390-map-layer-satellite-failure.png') });
    sat = 'ok';
    await button(page, 'Try again').click();
    st = await waitLayer(page, 'satellite', 'placeholder');
    check(st.layer === 'satellite' && st.satLoaded > 0, 'retry uses the SELECTED layer (satellite), not street, and recovers', JSON.stringify(st));
    sat = 'fail';
    await layerBtn(page, 'Street').click();
    st = await waitLayer(page, 'street', 'placeholder');
    check(st.layer === 'street' && st.status === 'placeholder' && await page.locator('[data-map-notice]').filter({ hasText: 'couldn’t load' }).count() === 0, 'an old satellite failure cannot poison the working street layer', JSON.stringify(st));
    await ctx.close(); sat = 'ok';
  }

  { // hung new layer, switching during pending requests, and late timers of the old layer
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    await findNearest(page); await showMap(page); await mapStatus(page, 'placeholder');
    sat = 'hang';
    await layerBtn(page, 'Satellite').click();
    let st = await waitLayer(page, 'satellite', 'tile-error', 14000);
    check(st.status === 'tile-error' && await text(page, 'The map pictures couldn’t load.'), 'hung layer: tiles that never answer are reported as failed after the time limit', JSON.stringify(st));
    await layerBtn(page, 'Street').click();
    st = await waitLayer(page, 'street', 'placeholder');
    check(st.status === 'placeholder', 'hung layer: switching back to street recovers honestly', JSON.stringify(st));
    // switch to the hanging satellite and away again BEFORE its limit: the abandoned layer's timer must not later flag street
    await layerBtn(page, 'Satellite').click(); await page.waitForTimeout(600);
    await layerBtn(page, 'Street').click();
    st = await waitLayer(page, 'street', 'placeholder');
    await page.waitForTimeout(11500); // longer than the 10 s tile limit
    st = await layerState(page);
    check(st.layer === 'street' && st.status === 'placeholder' && await page.locator('[data-map-notice]').filter({ hasText: 'couldn’t load' }).count() === 0, 'a switch during pending requests: the abandoned layer’s late timeout cannot turn street into an error', JSON.stringify(st));
    sat = 'ok';
    await layerBtn(page, 'Satellite').click();
    st = await waitLayer(page, 'satellite', 'placeholder');
    check(st.satLoaded > 0, 'after the source recovers, choosing Satellite works again', JSON.stringify(st));
    await ctx.close();
  }

  { // offline on the satellite layer still offers the list
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    await findNearest(page); await showMap(page); await mapStatus(page, 'placeholder');
    await layerBtn(page, 'Satellite').click(); await waitLayer(page, 'satellite', 'placeholder');
    sat = 'fail';
    await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('offline'))).catch(() => {});
    await zoomClick(page, 'out');
    check(await mapStatus(page, 'offline') === 'offline' && await text(page, 'You’re offline.'), 'offline on satellite: the map says so');
    await button(page, 'Show results list').click();
    check((await radioOn(page, 'List')) === 'true' && (await cardNames(page)).length === 4, 'offline on satellite: Show results list switches to the same 4 restrooms');
    await ctx.setOffline(false); sat = 'ok';
    await ctx.close();
  }
  check(external.filter((u) => !/maps\.apple\.com|google\.com\/maps/.test(u)).length === 0, 'no request left the test machine except the maps links the app was asked to open', external.filter((u) => !/maps\.apple\.com|google\.com\/maps/.test(u)).slice(0, 3).join(' '));
} finally { await browser.close(); mock.closeAllConnections?.(); mock.close(); app.close(); appIncomplete.close(); rmSync(outIncomplete, { recursive: true, force: true }); rmSync(EXPORT_HOME, { recursive: true, force: true }); if (!reuse) rmSync(out, { recursive: true, force: true }); }
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
