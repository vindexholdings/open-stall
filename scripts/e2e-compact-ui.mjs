#!/usr/bin/env node
// BR-11A (compact Nearby/List + Detail UI): real-browser measurements and acceptance checks against LOCAL MOCKS only.
// UI_PHASE=before : ONLY captures same-fixture screenshots and measurements (it works on the pre-change source) into docs/evidence/br11a/.
// default (after) : captures the same screenshots/measurements AND runs the acceptance assertions.
// Builds the real Expo web export; every non-loopback request is aborted. Children run with an explicit allowlist environment and a disposable HOME
// (ux-detail-env.mjs; environment hygiene, not an OS sandbox). Rendered pixel measurements are of the WEB export in headless Chromium at 390x844:
// they approximate, and are NOT, an iPhone measurement; owner review on a physical iPhone is still required.
import { loadAcceptance } from './compact-ui-gate.mjs';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { buildQaEnv } from './qa-env.mjs';
import { approvedChromePath, browserEnv, buildCleanEnv, makeTempHome } from './ux-detail-env.mjs';

const PHASE = process.env.UI_PHASE === 'before' ? 'before' : 'after';
const root = new URL('..', import.meta.url).pathname;
const SHOTS = join(root, 'docs/evidence', process.env.UI_EVIDENCE_DIR ?? 'br11a'); // BR-12A writes to docs/evidence/br12a (UI_EVIDENCE_DIR=br12a)
const MOCK_PORT = 54823;
const HOME_DIR = makeTempHome();
const HERE = { latitude: 44.5263, longitude: -109.0565, accuracy: 10 };

// ---------------------------------------------------------------- the ONE fixture used for BEFORE and AFTER (labelled synthetic content)
const row = (o) => ({ id: o.id, name: o.name, address_line: o.address ?? null, city: 'Cody', region: 'WY', postal_code: null, latitude: HERE.latitude + o.dlat, longitude: HERE.longitude,
  verification: o.verification, last_verified_at: o.verification === 'verified' ? '2026-09-01T00:00:00Z' : null, opening_hours: o.hours ?? null, fee_required: o.fee ?? null, key_required: o.key ?? null,
  purchase_required: o.purchase ?? null, wheelchair_accessible: o.wheelchair ?? null, gender_neutral: o.gn ?? null, baby_changing: o.baby ?? null, has_hot_water: null, has_cold_water: null,
  access_location: o.where ?? null, average_rating: o.rating ?? null, rating_count: o.count ?? 0, attribution: null, distance_m: null });
const ID = (n) => `3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d${String(n).padStart(2, '0')}`;
export const ROWS = [
  row({ id: ID(1), name: 'Cody Library Restroom', address: '1 Library Way', dlat: 0.001, verification: 'verified', key: false, purchase: false, fee: false, wheelchair: true, gn: true, baby: true, hours: 'Mo-Fr 09:00-18:00', rating: 4.5, count: 12 }),
  row({ id: ID(2), name: 'Park Pavilion Restroom', dlat: 0.003, verification: 'unverified', wheelchair: null }),
  row({ id: ID(3), name: 'Corner Gas Station', address: '9 Main St', dlat: 0.006, verification: 'verified', key: true, purchase: true, wheelchair: false, rating: 3, count: 4, where: 'Ask the cashier for the key' }),
  row({ id: ID(4), name: 'Far Trailhead Restroom', dlat: 0.009, verification: 'unverified', wheelchair: true }),
  row({ id: ID(5), name: 'Visitor Center Restroom', address: '836 Sheridan Ave', dlat: 0.012, verification: 'verified', fee: false, wheelchair: true, gn: true, baby: true, hours: 'Mo-Su 08:00-17:00', rating: 4, count: 6 }),
];
const NAMES = ROWS.map((r) => r.name);
const LIB = ROWS[0];
const requests = [];
let mode = 'ok'; // ok | error | cache (the app shows its offline notice when it falls back to saved data)

const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
const flatPng = (w, h, rgb) => { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = rgb[0]; raw[o + 1] = rgb[1]; raw[o + 2] = rgb[2]; } return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); };
const TILE = flatPng(256, 256, [221, 224, 229]);
const mock = createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${MOCK_PORT}`);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let body = ''; for await (const c of req) body += c;
  const json = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(obj)); };
  requests.push({ path: u.pathname });
  if (u.pathname === '/rest/v1/rpc/nearby_locations') return mode === 'error' ? json(500, { message: 'boom' }) : json(200, ROWS);
  if (u.pathname === '/rest/v1/rpc/nearest_verified_location') return json(200, []);
  if (u.pathname === '/rest/v1/rpc/get_public_location') { const id = JSON.parse(body || '{}').p_id; return json(200, ROWS.filter((r) => r.id === id)); }
  if (/^\/(tiles|sat)\/\d+\/\d+\/\d+\.png$/.test(u.pathname)) { res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', ...cors }); return res.end(TILE); }
  return json(404, { msg: 'not mocked' });
});
await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));

// ---------------------------------------------------------------- build + serve (allowlisted environment, disposable HOME)
const reuse = process.env.E2E_COMPACT_REUSE_BUILD;
const out = reuse ?? mkdtempSync(join(tmpdir(), 'open-stall-compact-'));
if (!existsSync(join(out, 'index.html'))) {
  execFileSync('npx', ['expo', 'export', '--clear', '--platform', 'web', '--output-dir', out], {
    cwd: join(root, 'apps/mobile'), stdio: 'inherit',
    env: buildCleanEnv(process.env, HOME_DIR, buildQaEnv({}, `http://127.0.0.1:${MOCK_PORT}`)),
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
let failures = 0; let passed = 0;
const check = (ok, name, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`); if (ok) passed++; else failures++; };
const external = [];
const browser = await chromium.launch({ executablePath: approvedChromePath(), args: ['--no-sandbox', '--disable-gpu', '--no-proxy-server'], env: browserEnv(process.env, HOME_DIR) });
const newPage = async ({ width = 390, height = 844 } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height }, permissions: ['geolocation'], geolocation: HERE });
  await ctx.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.protocol === 'data:') return route.continue();
    external.push(url.href); return route.abort();
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(20000);
  return { ctx, page };
};
const scaleText = (page, k) => page.evaluate((f) => {
  for (const el of document.querySelectorAll('body *')) {
    const c = getComputedStyle(el);
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) { el.style.fontSize = `${parseFloat(c.fontSize) * f}px`; if (c.lineHeight !== 'normal') el.style.lineHeight = `${parseFloat(c.lineHeight) * f}px`; }
  }
}, k);
const openNearby = async (page) => { await page.goto(`${base}/`); await page.getByRole('button', { name: 'Find Nearest Restroom' }).click().catch(() => {}); await page.getByText('Cody Library Restroom', { exact: false }).first().waitFor({ state: 'visible', timeout: 30000 }); await page.waitForTimeout(400); };

/** Page-relative geometry of the landmarks, identical logic for BEFORE and AFTER. Pixels are CSS px in the 390x844 viewport. */
const measureNearby = (page) => page.evaluate((names) => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), height: Math.round(b.height), left: Math.round(b.left), width: Math.round(b.width) }; };
  const vis = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const nav = document.querySelector('[role="navigation"][aria-label="Main"]');
  // BR-12B: the search floats just above the navigation, so the usable area ends at the top of the floating search (or the nav when there is none)
  const searchInput = [...document.querySelectorAll('input')].find((e) => /Search these restrooms/.test(e.getAttribute('aria-label') || ''));
  const floating = searchInput ? [...(function* () { for (let a = searchInput.parentElement; a; a = a.parentElement) yield a; })()].find((a) => getComputedStyle(a).position === 'absolute') : null;
  const navTop = Math.min(nav ? Math.round(nav.getBoundingClientRect().top) : window.innerHeight, floating ? Math.round(floating.getBoundingClientRect().top) : window.innerHeight);
  const q = (s) => [...document.querySelectorAll(s)].filter(vis);
  const byText = (t, sel = '*') => q(sel).find((e) => (e.textContent || '').trim() === t);
  const search = q('input').find((e) => /Search these restrooms/.test(e.getAttribute('aria-label') || ''));
  const filters = q('[role="button"]').find((e) => /Show filters/.test(e.getAttribute('aria-label') || ''));
  const radio = q('[role="radio"]').find((e) => (e.getAttribute('aria-label') || e.textContent || '').trim() === 'List');
  const radioGroup = radio?.closest('[role="radiogroup"]') ?? radio?.parentElement;
  const h1 = q('h1,[role="heading"][aria-level="1"]')[0];
  const rows = names.map((n) => {
    const heads = q('[role="heading"]').filter((e) => (e.textContent || '').trim() === n);
    heads.sort((a, b) => Number(!!b.closest('[data-testid="place-card"]')) - Number(!!a.closest('[data-testid="place-card"]')));
    const head = heads[0];
    // BR-12B: the closest match is the featured place card (its direct navigation is "Navigate in ..."); other places are rows with "Directions to ..."
    const card = head?.closest('[data-testid="place-card"]');
    const dir = card ? [...card.querySelectorAll('[role="button"]')].find((e) => /^Navigate in /.test(e.getAttribute('aria-label') || '') || /^Navigate in /.test((e.textContent || '').trim()))
      : q('[role="button"],button,a,[role="link"]').find((e) => (e.getAttribute('aria-label') || '') === `Directions to ${n}`);
    // the visual row/card: the nearest ancestor that is a list item, a region, or a bordered block holding both the name and its directions control
    let box = head; while (box && box.parentElement && !(box.contains(dir) || !dir)) box = box.parentElement;
    if (card) box = card;
    return { name: n, head: r(head), directions: r(dir), box: r(box), copies: heads.length, card: !!card };
  });
  const unique = rows.filter((x) => x.head);
  // a row needs its Directions above the floor too; the featured card is tall (map + inventory), so there the name/distance/status block must be above it and Navigate must exist as a 44 px target (its own position is recorded)
  const usable = unique.filter((x) => x.head.bottom <= navTop && x.directions && (x.card || x.directions.bottom <= navTop) && x.directions.height >= 40);
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight }, navTop,
    title: r(h1), search: r(search), filters: r(filters), switch: r(radioGroup),
    firstRowTop: unique.length ? Math.min(...unique.map((x) => x.head.top)) : null,
    rows: unique.map((x) => ({ name: x.name, top: x.head.top, boxTop: x.box ? x.box.top : null, boxHeight: x.box ? x.box.height : null, dirW: x.directions?.width ?? null, dirH: x.directions?.height ?? null, dirBottom: x.directions?.bottom ?? null })),
    usableAboveNav: usable.map((x) => x.name),
    scrollHeight: Math.max(0, ...[...document.querySelectorAll('div')].filter((d) => { const s = getComputedStyle(d); return /(auto|scroll)/.test(s.overflowY) && d.scrollHeight > d.clientHeight; }).map((d) => d.scrollHeight)),
    bodyFontPx: Math.round(parseFloat(getComputedStyle(document.querySelector('[role="heading"][aria-level="2"]') ?? document.body).fontSize)),
  };
}, NAMES);
const measureDetail = (page) => page.evaluate((libName) => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), height: Math.round(b.height), left: Math.round(b.left), width: Math.round(b.width) }; };
  const vis = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const q = (s) => [...document.querySelectorAll(s)].filter(vis);
  const nav = document.querySelector('[role="navigation"][aria-label="Main"]');
  const navTop = nav ? Math.round(nav.getBoundingClientRect().top) : window.innerHeight;
  const byLabel = (re, sel = '[role="button"],button,a,[role="link"]') => q(sel).find((e) => re.test((e.getAttribute('aria-label') || e.textContent || '').trim()));
  const name = q('[role="heading"]').find((e) => (e.textContent || '').trim() === libName);
  const checkIn = byLabel(/^Check in/i) ?? byLabel(/check.?in/i);
  const apple = byLabel(/Apple Maps/i); const google = byLabel(/Google Maps/i);
  const corrections = q('[role="button"],button').filter((e) => /^(Suggest a correction|Correct|Report)/i.test((e.getAttribute('aria-label') || '').trim()) || /^\?$/.test((e.textContent || '').trim()));
  const mapEl = document.querySelector('.leaflet-container');
  const scroller = [...document.querySelectorAll('div')].filter((d) => { const s = getComputedStyle(d); return /(auto|scroll)/.test(s.overflowY) && d.scrollHeight > d.clientHeight; }).sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
  const aboveNav = (b) => !!b && b.bottom <= navTop;
  const targets = [name, checkIn, apple, google].map(r);
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight }, navTop, name: r(name), checkIn: r(checkIn), apple: r(apple), google: r(google), corrections: corrections.map(r).slice(0, 8),
    map: mapEl ? r(mapEl) : null, scrollHeight: scroller ? scroller.scrollHeight : 0,
    nameAboveFold: aboveNav(r(name)), checkInAboveFold: aboveNav(r(checkIn)), directionsAboveFold: aboveNav(r(apple)) || aboveNav(r(google)),
    anyTargetBelow44: [checkIn, apple, google].map(r).filter(Boolean).some((b) => b.height < 40), targets,
  };
}, LIB.name);

const record = {};
const shot = (page, file, opts = {}) => page.screenshot({ path: join(SHOTS, `${PHASE}-${file}.png`), ...opts });

try {
  // ----- measurements and screenshots (BEFORE and AFTER with the identical fixture and viewport)
  for (const [w, h, scale, label] of [[390, 844, 1, '390'], [320, 640, 1, '320'], [390, 844, 2, '390-text200']]) {
    const { ctx, page } = await newPage({ width: w, height: h });
    await openNearby(page);
    if (scale !== 1) { await scaleText(page, scale); await page.waitForTimeout(500); }
    record[`nearby-${label}`] = await measureNearby(page);
    await shot(page, `nearby-${label}`);
    if (label === '390') await shot(page, 'nearby-390-full', { fullPage: true });
    await ctx.close();
    const d = await newPage({ width: w, height: h });
    await d.page.goto(`${base}/location/${LIB.id}`); await d.page.getByRole('heading', { name: LIB.name }).first().waitFor({ state: 'visible', timeout: 30000 }); await d.page.waitForTimeout(600);
    if (scale !== 1) { await scaleText(d.page, scale); await d.page.waitForTimeout(500); }
    record[`detail-${label}`] = await measureDetail(d.page);
    await shot(d.page, `detail-${label}`);
    if (label === '390') await shot(d.page, 'detail-390-full', { fullPage: true });
    await d.ctx.close();
  }
  // restriction-rich and sparse/unknown detail (390 default)
  for (const [key, id] of [['restricted', ID(3)], ['sparse', ID(2)]]) {
    const d = await newPage();
    await d.page.goto(`${base}/location/${id}`); await d.page.getByRole('heading', { name: ROWS.find((x) => x.id === id).name }).first().waitFor({ state: 'visible', timeout: 30000 }); await d.page.waitForTimeout(600);
    await shot(d.page, `detail-390-${key}`, { fullPage: false });
    await d.ctx.close();
  }
  // offline notice (cached/offline state)
  {
    const { ctx, page } = await newPage();
    await openNearby(page);
    mode = 'error';
    await page.reload();
    // The backend fails, so the app shows its saved list with an offline notice when it has one, otherwise its load-failure notice: capture whichever state it reaches (never a silent pass).
    await page.waitForTimeout(2500);
    record['nearby-390-offline'] = { ...(await measureNearby(page)), note: 'state after the backend failed on reload (saved list with offline notice, or the load-failure notice)' };
    await shot(page, 'nearby-390-offline');
    mode = 'ok'; await ctx.close();
  }
  writeFileSync(join(SHOTS, `measurements-${PHASE}.json`), JSON.stringify(record, null, 2));
  const m = record['nearby-390'];
  console.log(`MEASURE ${PHASE} nearby 390x844: titleBottom=${m.title?.bottom} searchH=${m.search?.height} switchH=${m.switch?.height} firstRowTop=${m.firstRowTop} usableAboveNav=${m.usableAboveNav.length} [${m.usableAboveNav.join(' | ')}] navTop=${m.navTop} scrollH=${m.scrollHeight}`);
  const dm = record['detail-390'];
  console.log(`MEASURE ${PHASE} detail 390x844: nameBottom=${dm.name?.bottom} checkIn=${JSON.stringify(dm.checkIn)} apple=${JSON.stringify(dm.apple)} map=${JSON.stringify(dm.map)} scrollH=${dm.scrollHeight}`);

  if (PHASE === 'after') {
    // FAIL CLOSED (Work C2): a missing/invalid acceptance module throws here and fails the run; only the explicit BEFORE capture skips acceptance.
    const runAcceptance = await loadAcceptance(new URL('./compact-ui-acceptance.mjs', import.meta.url).href);
    await runAcceptance({ base, newPage, check, record, NAMES, ROWS, ID, mock: { set: (v) => { mode = v; } }, requests, scaleText, openNearby, measureNearby, measureDetail, shot });
  }
  // The only non-local URL allowed is the external maps link the harness itself opened by pressing Directions (blocked at the network edge, never fetched).
  const stray = external.filter((u) => !u.startsWith('https://www.google.com/maps/dir/?api=1&destination='));
  check(stray.length === 0, 'no non-local request was attempted (apart from the pressed external Directions link)', JSON.stringify(stray.slice(0, 3)));
} finally {
  await browser.close(); app.close(); mock.closeAllConnections?.(); mock.close();
  if (!reuse) rmSync(out, { recursive: true, force: true });
  rmSync(HOME_DIR, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
