#!/usr/bin/env node
// M3 / BR-11A: real-browser test of the compact featured (closest) row on the home screen (honest unknowns, one-touch Directions, keyboard,
// no extra requests, row follows search, 320/390/wide and 200% text) against a LOCAL MOCK of the REST backend. The M3 expandable card was
// replaced by the compact featured row (owner direction, BR-11A); the honest-unknown and no-extra-request guarantees are kept.
// Builds the actual Expo web export and drives it with Playwright (headless Chromium). Contacts no real service. Writes screenshots to docs/evidence/m3/.
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { deflateSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

const root = new URL('..', import.meta.url).pathname;
const MOCK_PORT = 54713;
const ANON = 'mock-anon-key-not-real';
const SHOTS = join(root, 'docs/evidence/m3');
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
const mk = (o) => ({ id: o.id, name: o.name, address_line: o.address ?? null, city: 'Cody', region: 'WY', postal_code: null, latitude: o.lat, longitude: -109.0565, verification: o.verification ?? 'verified',
  last_verified_at: (o.verification ?? 'verified') === 'verified' ? '2026-09-01T00:00:00Z' : null, opening_hours: o.hours ?? null, fee_required: o.fee ?? null, key_required: o.key ?? null, purchase_required: o.purchase ?? null,
  wheelchair_accessible: o.wheelchair ?? null, gender_neutral: null, baby_changing: null, has_hot_water: o.hot ?? null, has_cold_water: null, access_location: o.where ?? null, average_rating: null, rating_count: 0, attribution: null, distance_m: null });
const LIB = '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d01';
const ROWS = [
  mk({ id: LIB, name: 'Cody Library Restroom', address: '1 Library Way', lat: 44.5273, key: false, purchase: false, wheelchair: true, hot: true, hours: 'Mo-Su 06:00-22:00', where: 'Behind the main entrance' }),
  mk({ id: '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d03', name: 'Corner Gas Station', address: '9 Main St', lat: 44.534, key: true, purchase: true }),
  // nothing reported at all: the expanded card must say "not reported", never "No"
  mk({ id: '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d06', name: 'Quiet Park Restroom', lat: 44.530, verification: 'unverified' }),
];
const requests = [];
// A flat 256x256 PNG built with zlib only (the same pattern as scripts/e2e-maps.mjs and the QA mock server), served for every tile request.
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
const flatPng = (w, h, rgb) => { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3); } return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]); };
const TILE = flatPng(256, 256, [221, 224, 229]);
const mock = createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${MOCK_PORT}`);
  const cors = { connection: 'close', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let body = ''; for await (const c of req) body += c;
  const data = body ? JSON.parse(body) : {};
  const json = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(obj)); };
  requests.push({ path: u.pathname, auth: req.headers.authorization ?? null });
  if (/^\/tiles\/\d+\/\d+\/\d+\.png$/.test(u.pathname)) { res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', ...cors }); return res.end(TILE); }
  if (u.pathname === '/rest/v1/rpc/nearby_locations') return json(200, ROWS);
  if (u.pathname === '/rest/v1/rpc/nearest_verified_location') return json(200, []);
  if (u.pathname === '/rest/v1/rpc/get_public_location') return json(200, ROWS.filter((r) => r.id === data.p_id));
  return json(404, { msg: 'not mocked' });
});
await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));

// ---------------------------------------------------------------- build + serve the web app
// E2E_HOME_CARD_REUSE_BUILD=<dir> reuses (and keeps) a previous export for quick local iteration; CI never sets it.
const reuse = process.env.E2E_HOME_CARD_REUSE_BUILD;
const out = reuse ?? mkdtempSync(join(tmpdir(), 'open-stall-home-card-'));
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
const scaleText = (page, k) => page.evaluate((f) => {
  for (const el of document.querySelectorAll('body *')) {
    const c = getComputedStyle(el);
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) { el.style.fontSize = `${parseFloat(c.fontSize) * f}px`; if (c.lineHeight !== 'normal') el.style.lineHeight = `${parseFloat(c.lineHeight) * f}px`; }
  }
}, k);

const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

// BR-12B: the closest match is the featured place card (heading "Nearest" / "Closest match", small map, full inventory, Navigate), not a list row.
const featuredRow = (page) => page.locator('[data-testid="place-card"]');
const featured = (page) => featuredRow(page).getByRole('link', { name: /^[^.]+\. / });
const inventory = (page) => featuredRow(page).getByRole('list', { name: 'Amenities and access' }).getByRole('listitem').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
const home = async (page) => { await page.goto(`${base}/`); await button(page, 'Find Nearest Restroom').click(); await featured(page).first().waitFor({ state: 'visible' }); };
const calls = (p) => requests.filter((r) => r.path === p).length;

try {
  { // the featured row: honest facts, one-touch Directions, keyboard, no extra requests
    const { ctx, page } = await newPage();
    await page.addInitScript(() => { window.__geo = 0; const g = navigator.geolocation; const orig = g.getCurrentPosition.bind(g); g.getCurrentPosition = (...a) => { window.__geo++; return orig(...a); }; });
    await home(page);
    const row = featuredRow(page);
    const rowText = (await row.innerText()).replace(/\s+/g, ' ');
    check(await featured(page).count() === 1 && /Cody Library Restroom/.test(rowText), 'home: the featured row names the nearest restroom, once');
    check(!/\d+(\.\d+)? (ft|mi)/.test(rowText) && await row.getByRole('button', { name: /^Navigate in / }).count() === 1, 'home: the featured card omits unavailable distances and keeps one-touch Navigate');
    const inv = await inventory(page);
    check(inv[0] === 'Key required: No, not required' && inv[1] === 'Purchase required: No, not required' && inv[3] === 'Wheelchair accessible: Yes', 'home: known facts are shown in words in the complete inventory', inv.join(' | '));
    check(inv[2] === 'Fee required: Not reported' && inv[5] === 'Baby changing: Not reported' && !inv.some((x) => /: No$/.test(x) && /Fee|Baby/.test(x)), 'home: unreported facts say "Not reported", never "No"', inv.join(' | '));
    check(await page.getByText('Behind the main entrance').count() === 0 && rowText.includes('Mo-Su 06:00-22:00') && rowText.includes('Access unconfirmed'), 'home: show listed hours without promising restroom access');
    const before = { nearby: calls('/rest/v1/rpc/nearby_locations'), detail: calls('/rest/v1/rpc/get_public_location'), geo: await page.evaluate(() => window.__geo) };
    const urlBefore = page.url();
    await row.getByRole('button', { name: /^Navigate in / }).focus();
    check(page.url() === urlBefore && calls('/rest/v1/rpc/get_public_location') === before.detail && await page.evaluate(() => window.__geo) === before.geo, 'home: no extra backend request and no new location request from the row');
    check(requests.every((r) => r.auth === null || r.auth === `Bearer ${ANON}`), 'home: signed-out discovery stays anonymous (only the public anon key is ever sent; no user token)');
    const box = await row.getByRole('button', { name: /^Navigate in / }).boundingBox();
    check(box.height >= 44 && box.width >= 44, 'home: the Navigate target is at least 44 px', JSON.stringify(box));
    await page.screenshot({ path: join(SHOTS, '390-home-featured.png') });
    // keyboard: the row link opens details with Enter
    await featured(page).focus();
    await page.keyboard.press('Enter');
    await button(page, 'Travel mode and pin').waitFor({ state: 'visible' });
    check(page.url().includes(`/location/${LIB}`), 'actions: Enter on the row opens the restroom page');
    await page.goBack();
    await featured(page).first().waitFor({ state: 'visible' });
    check(await featured(page).count() === 1, 'actions: Back returns to the home list');
    check(!(await overflowX(page)), '390: nothing scrolls sideways');
    await ctx.close();
  }
  { // the featured row follows search; unknown facts stay unknown; filters keep working
    const { ctx, page } = await newPage();
    await home(page);
    await page.getByLabel('Search these restrooms').fill('Quiet');
    await page.getByRole('link', { name: /^Quiet Park Restroom\./ }).waitFor({ state: 'visible' });
    check(await featured(page).count() === 1 && await featuredRow(page).getByRole('heading', { name: 'Closest match', level: 2 }).count() === 1, 'search: the featured card becomes the closest match and the heading says so');
    const t = (await featuredRow(page).innerText()).replace(/\s+/g, ' ');
    const invQ = await inventory(page);
    check(invQ.length === 8 && invQ.every((x) => /: Not reported$/.test(x)), 'unknowns: a place with nothing reported says "Not reported" for every item and invents nothing', invQ.join(' | '));
    check(/Unverified/.test(t), 'unknowns: unverified status is stated on the row', t);
    await page.screenshot({ path: join(SHOTS, '390-home-featured-unknown.png') });
    await page.getByLabel('Search these restrooms').fill('');
    await page.getByRole('link', { name: /^Cody Library Restroom\./ }).waitFor({ state: 'visible' });
    check(await featured(page).count() === 1, 'search: clearing it returns the nearest restroom to the featured row');
    await page.getByRole('button', { name: /^Show filters/ }).click();
    await page.getByRole('dialog').waitFor({ state: 'visible' });
    check(await page.getByRole('dialog').count() === 1, 'filters: the filter dialog still opens from the home screen');
    await page.keyboard.press('Escape');
    check(await page.getByRole('radio', { name: 'Map' }).count() === 1 && await page.getByRole('radio', { name: 'List' }).count() === 1, 'regression: the List/Map switch is still there');
    await ctx.close();
  }
  { // Work's M3 review, kept for the compact row: the featured row follows the nearest restroom and never shows another place's facts
    const { ctx, page } = await newPage();
    const reqStart = requests.length;
    await home(page);
    const search = page.getByLabel('Search these restrooms');
    const nameOf = async () => (await featured(page).getAttribute('aria-label')).split('. ')[0];
    check(await nameOf() === 'Cody Library Restroom', 'round trip: A (Cody Library Restroom) is nearest');
    await search.fill('Corner');
    await page.getByRole('link', { name: /^Corner Gas Station\./ }).waitFor({ state: 'visible' });
    check(!(await inventory(page)).some((x) => /(Wheelchair accessible|Hot water): Yes/.test(x)), 'round trip: B (Corner Gas Station) is featured with none of A’s facts');
    await search.fill('');
    await page.getByRole('link', { name: /^Cody Library Restroom\./ }).waitFor({ state: 'visible' });
    check(await nameOf() === 'Cody Library Restroom', 'round trip: A is nearest again');
    await search.fill('zzzz-no-such-restroom');
    await featured(page).waitFor({ state: 'detached' }).catch(() => {});
    check(await featured(page).count() === 0, 'no result: no featured row is shown (no stale row)');
    await search.fill('');
    await page.getByRole('link', { name: /^Cody Library Restroom\./ }).waitFor({ state: 'visible' });
    check(await nameOf() === 'Cody Library Restroom', 'no result: A -> none -> A returns the featured row');
    const mine = requests.slice(reqStart);
    check(mine.filter((r) => r.path === '/rest/v1/rpc/get_public_location').length === 0 && mine.every((r) => r.auth === null || r.auth === `Bearer ${ANON}`), 'round trip: no detail request and no user token in this flow');
    await ctx.close();
  }
  { // widths and 200% text: the featured row fits with nothing sideways, targets stay 44 px
    for (const [w, h, tag] of [[320, 568, '320'], [390, 844, '390'], [1100, 800, 'wide']]) {
      const { ctx, page } = await newPage({ width: w, height: h });
      await home(page);
      check(!(await overflowX(page)), `${tag}: nothing scrolls sideways`);
      const inside = await featuredRow(page).evaluate((el) => { const r = el.getBoundingClientRect(); return [...el.querySelectorAll('*')].filter((c) => !c.closest('.leaflet-container')).every((c) => c.getBoundingClientRect().right <= r.right + 1); });
      check(inside, `${tag}: row content stays inside the row`);
      await page.screenshot({ path: join(SHOTS, `${tag}-home-featured.png`) });
      if (tag !== 'wide') {
        await scaleText(page, 2); await page.waitForTimeout(400);
        check(!(await overflowX(page)), `${tag} at 200% text: nothing scrolls sideways`);
        const d = await featuredRow(page).getByRole('button', { name: /^Navigate in / }).boundingBox();
        check(!!d && d.height >= 44 && d.width >= 44, `${tag} at 200% text: Navigate keeps a 44 px target`, JSON.stringify(d));
        const inside2 = await featuredRow(page).evaluate((el) => { const r = el.getBoundingClientRect(); return [...el.querySelectorAll('*')].filter((c) => !c.closest('.leaflet-container')).every((c) => c.getBoundingClientRect().right <= r.right + 1); });
        check(inside2, `${tag} at 200% text: row content stays inside the row`);
        await featuredRow(page).evaluate((el) => el.scrollIntoView({ block: 'start' })); await page.waitForTimeout(150);
        await page.screenshot({ path: join(SHOTS, `${tag}-home-featured-text200.png`) });
      }
      await ctx.close();
    }
  }
  check(external.length === 0, 'no request left the test machine', external.slice(0, 3).join(' '));
} finally { await browser.close(); mock.closeAllConnections?.(); mock.close(); app.close(); }
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
