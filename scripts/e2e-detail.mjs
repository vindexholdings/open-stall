#!/usr/bin/env node
// Real-browser test of the restroom detail + evidence/reporting experience (R2) against LOCAL MOCKS of the
// auth and REST backends. Builds the actual Expo web export and drives it with Playwright (headless Chromium).
// Covers: rich vs sparse (unknown-fact, unverified, unrated) restrooms, narrow and wide layouts, load/missing/error
// recovery, the signed-out boundary and sign-in return, rating/observation/report flows with validation, server
// failures, auth failures and double-tap protection. Contacts no real service: every non-local request is aborted.
// Writes screenshots to docs/evidence/r2/.
import { Buffer } from 'node:buffer';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

const root = new URL('..', import.meta.url).pathname;
const MOCK_PORT = 54499;
const ANON = 'mock-anon-key-not-real';
const SHOTS = join(root, 'docs/evidence/r2');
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
const RICH = '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d11';
const SPARSE = '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d12';
const PRESENT = '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d15';
const ABSENT = '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d16';
const BROKEN = '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d13';
const GONE = '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d14';
const base_row = { address_line: null, city: 'Cody', region: 'WY', postal_code: null, latitude: 44.5273, longitude: -109.0565, last_verified_at: null, opening_hours: null,
  fee_required: null, key_required: null, purchase_required: null, wheelchair_accessible: null, gender_neutral: null, baby_changing: null, has_hot_water: null,
  has_cold_water: null, access_location: null, average_rating: null, rating_count: 0, attribution: null, distance_m: null };
const ROWS = {
  [RICH]: { ...base_row, id: RICH, name: 'Cody Library Restroom', address_line: '1 Library Way', verification: 'verified', last_verified_at: '2026-09-01T00:00:00Z',
    key_required: false, purchase_required: false, wheelchair_accessible: true, baby_changing: false, has_hot_water: true, opening_hours: 'Mo-Su 06:00-22:00',
    access_location: 'Behind the main desk', average_rating: 4.5, rating_count: 12, attribution: 'Data © OpenStreetMap contributors' },
  [SPARSE]: { ...base_row, id: SPARSE, name: 'Park Pavilion Restroom', verification: 'unverified' },
  // every fact known present / every fact confirmed absent: the two ends of the truth table
  [PRESENT]: { ...base_row, id: PRESENT, name: 'All Present Restroom', verification: 'verified', fee_required: true, key_required: true, purchase_required: true, wheelchair_accessible: true, gender_neutral: true, baby_changing: true, has_hot_water: true, has_cold_water: true },
  [ABSENT]: { ...base_row, id: ABSENT, name: 'All Absent Restroom', verification: 'verified', fee_required: false, key_required: false, purchase_required: false, wheelchair_accessible: false, gender_neutral: false, baby_changing: false, has_hot_water: false, has_cold_water: false },
};
const acct = { reviews: 0, reports: [], favoritesAdds: 0, favorite: false, review: null, checkins: 0 };
let fail = 'none'; // none | server | auth  (applies to write functions)
let delay = 0;
let lose = null; // { fn, times }: the mutation IS recorded, but the response is lost (socket destroyed)
const requests = [];
const mock = createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${MOCK_PORT}`);
  const cors = { connection: 'close', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let body = ''; for await (const c of req) body += c;
  const data = body ? JSON.parse(body) : {};
  const json = (status, obj, extra = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...cors, ...extra }); res.end(JSON.stringify(obj)); };
  requests.push({ path: u.pathname, auth: req.headers.authorization ?? null, body: data });
  if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') return data.email === USER.email && data.password === GOOD_PW ? json(200, session()) : json(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
  if (u.pathname === '/auth/v1/token') return json(200, session());
  if (u.pathname === '/auth/v1/user') return json(200, USER);
  if (u.pathname === '/auth/v1/logout') { res.writeHead(204, cors); return res.end(); }
  if (u.pathname === '/rest/v1/rpc/nearby_locations' || u.pathname === '/rest/v1/rpc/nearest_verified_location') return json(200, []);
  if (u.pathname.startsWith('/rest/v1/rpc/')) {
    const fn = u.pathname.slice('/rest/v1/rpc/'.length);
    if (fn === 'get_public_location') {
      if (data.p_id === BROKEN) return json(500, { message: 'boom' });
      return json(200, ROWS[data.p_id] ? [ROWS[data.p_id]] : []);
    }
    if (req.headers.authorization !== `Bearer ${JWT}`) return json(401, { code: '28000', message: 'not authenticated' });
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const write = ['add_favorite', 'remove_favorite', 'submit_review', 'delete_my_review', 'submit_report', 'check_in'].includes(fn);
    if (write && fail === 'server') return json(500, { message: 'internal error' });
    if (write && fail === 'auth') return json(401, { code: 'PGRST301', message: 'JWT expired' });
    const lost = lose && lose.fn === fn && lose.times > 0 && (lose.times--, true);
    const reply = lost ? () => req.socket.destroy() : json;
    if (fn === 'list_my_favorites') return reply(200, acct.favorite ? [ROWS[RICH]] : []);
    if (fn === 'add_favorite') { acct.favoritesAdds++; acct.favorite = true; return reply(200, { added: true, count: 1, limit: 5 }); }
    if (fn === 'remove_favorite') { acct.favorite = false; return reply(200, null); }
    if (fn === 'get_my_review') return reply(200, acct.review);
    if (fn === 'submit_review') { acct.reviews++; acct.review = { rating: data.p_rating, mode: data.p_mode, observations: data.p_observations }; return reply(200, { rating: data.p_rating }); }
    if (fn === 'delete_my_review') { acct.review = null; return reply(200, null); }
    if (fn === 'submit_report') { acct.reports.push(data); return reply(200, null); }
    if (fn === 'check_in') { acct.checkins++; return reply(200, { checkin_id: 'c1' }); }
    if (fn === 'get_my_profile') return json(200, [{ display_name: null, preferred_mode: 'plain', default_transport: 'walk', points_balance: 0 }]);
  }
  return json(404, { msg: 'not mocked' });
});
await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));

// ---------------------------------------------------------------- build + serve the web app
// E2E_DETAIL_REUSE_BUILD=<dir> reuses (and keeps) a previous export for quick local iteration; CI never sets it.
const reuse = process.env.E2E_DETAIL_REUSE_BUILD;
const out = reuse ?? mkdtempSync(join(tmpdir(), 'open-stall-detail-'));
if (!existsSync(join(out, 'index.html'))) {
  execFileSync('npx', ['expo', 'export', '--clear', '--platform', 'web', '--output-dir', out], {
    cwd: join(root, 'apps/mobile'), stdio: 'inherit',
    env: { ...process.env, EXPO_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${MOCK_PORT}`, EXPO_PUBLIC_SUPABASE_ANON_KEY: ANON, EXPO_PUBLIC_MAP_TILE_URL: `http://127.0.0.1:${MOCK_PORT}/tiles/{z}/{x}/{y}.png` },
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
const browser = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox', '--disable-gpu', '--no-proxy-server'] });
const newPage = async ({ width = 390, height = 844 } = {}) => {
  const ctx = await browser.newContext({ viewport: { width, height }, permissions: ['geolocation'], geolocation: HERE });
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
const headings = (page) => page.locator('[role="heading"]').allInnerTexts();
/** Activates a button twice within one JS task, before React can re-render it as disabled. */
const doubleActivate = (page, name) => page.evaluate((n) => {
  const b = [...document.querySelectorAll('[role="button"]')].find((e) => (e.getAttribute('aria-label') || e.textContent || '').trim() === n);
  if (!b) throw new Error(`no button ${n}`);
  b.click(); b.click();
}, name);
const count = (path) => requests.filter((r) => r.path.endsWith(path)).length;
/** The compact detail keeps secondary content under labeled disclosures: open one (once) before looking inside it. */
const openDisclosure = async (page, name) => { const b = page.getByRole('button', { name, exact: true }); if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click(); };
const labelsOf = (page, name) => page.getByRole('list', { name, exact: true }).getByRole('listitem').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
/** Every fact, by where the compact screen puts it: known access restrictions, reported positive amenities, and the rest under "More details". */
const factGroups = async (page) => { await openDisclosure(page, 'More details'); const g = async (n) => ((await page.getByRole('list', { name: n, exact: true }).count()) ? labelsOf(page, n) : []); return { access: await g('Access'), amenities: await g('Amenities'), more: await g('More details') }; };
async function signIn(page, next) {
  await page.goto(`${base}/auth/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel('Email', { exact: true }).fill(USER.email);
  await page.getByLabel('Password', { exact: true }).fill(GOOD_PW);
  await button(page, 'Sign in').click();
}

try {
  // 1. Rich restroom, phone width, signed out
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/location/${RICH}`);
    check(await text(page, 'Cody Library Restroom'), 'detail loads signed out');
    check((await page.locator('[role="heading"][aria-level="1"]').count()) === 1, 'detail has exactly one level-1 heading');
    const h = await headings(page);
    check((await page.getByRole('button', { name: 'Map and travel mode', exact: true }).count()) === 1, 'the map and travel mode sit in one labeled disclosure (BR-11A: map deferred below the fold)', JSON.stringify(h));
    const order = await page.evaluate(() => [...document.querySelectorAll('[role="button"]')].map((e) => e.getAttribute('aria-label') || (e.textContent || '').trim()).filter((n) => ['Check in', 'More details', 'About these details', 'Save, rate or report'].includes(n)));
    check(JSON.stringify(order) === JSON.stringify(['Check in', 'More details', 'About these details', 'Save, rate or report']), 'reading order: Check in near the summary, then the three labeled disclosures', JSON.stringify(order));
    check((await page.getByRole('button', { name: 'More details', exact: true }).getAttribute('aria-expanded')) === 'false' && (await page.getByRole('button', { name: 'About these details', exact: true }).getAttribute('aria-expanded')) === 'false' && (await page.getByRole('button', { name: 'Save, rate or report', exact: true }).getAttribute('aria-expanded')) === 'false', 'the secondary sections start collapsed and say so (aria-expanded false)');
    check((await page.getByRole('heading', { name: 'Access', exact: true }).count()) === 0 && (await page.getByRole('heading', { name: 'Amenities', exact: true }).count()) === 0, 'access and amenities are grouped lists, not repeated cards with headings');
    check(await text(page, 'Verified Sep 2026'), 'the verified badge shows text and date');
    check(await text(page, 'Community rating 4.5 / 5 (12 ratings)'), 'the rating is labeled as a community rating with its count');
    // D3 truth table, mixed row: present / confirmed absent / unknown, each as its own feature-specific phrase
    const g1 = await factGroups(page);
    check(JSON.stringify(g1) === JSON.stringify({ access: ['No key needed', 'No purchase required'], amenities: ['Wheelchair accessible', 'Hot water available'], more: ['Fee not reported', 'Gender-neutral not reported', 'No baby changing', 'Cold water not reported'] }), 'each fact reads in its own words and sits in exactly one group (known restrictions, reported amenities, the rest under More details)', JSON.stringify(g1));
    check(g1.more.includes('Cold water not reported') && g1.more.includes('No baby changing'), 'a confirmed-absent amenity and a not-reported one stay reachable under More details');
    check((await page.getByText('Yes', { exact: true }).count()) === 0 && (await page.getByText('No', { exact: true }).count()) === 0 && (await page.getByText('Not reported', { exact: true }).count()) === 0, 'D3: no repeated Yes / No / Not reported column');
    check(!(await page.locator('body').innerText()).includes('No fee to use'), 'D3: "no purchase required" does not imply "no fee": the unknown fee is not shown as absent');
    check(await text(page, 'Hours: Mo-Su 06:00-22:00 (may be out of date)'), 'hours carry the public-source caveat');
    check(await text(page, 'Where: Behind the main desk'), 'the access location note is shown (under More details)');
    check(!/min (walk|bike|drive)/i.test(await page.locator('body').innerText()), 'D3: no invented walking, biking or driving minutes on the details page');
    check((await page.getByRole('button', { name: 'Back', exact: true }).count()) === 0 && (await page.getByRole('button', { name: 'Go to nearby restrooms' }).count()) === 1, 'D3: opened directly, the control is the named "Nearby restrooms", never a fake Back');
    check(await text(page, 'Data © OpenStreetMap contributors'), 'source attribution is shown');
    await openDisclosure(page, 'About these details');
    check(await text(page, 'Ratings come from signed-in community members'), 'the page explains that ratings are separate from verification');
    check(!(await page.locator('body').innerText()).includes('Offline:'), 'no offline banner when online');
    await page.screenshot({ path: join(SHOTS, 'narrow-1-detail-rich.png'), fullPage: true });
    // a 320 px reflow check
    await page.setViewportSize({ width: 320, height: 700 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 1, 'no horizontal scroll at 320 px', `overflow ${overflow}px`);
    await ctx.close();
  }

  // 2. Sparse, unverified, unrated restroom: nothing is invented
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/location/${SPARSE}`);
    check(await text(page, 'Park Pavilion Restroom'), 'sparse detail loads');
    check(await text(page, 'Unverified restroom'), 'unverified restrooms carry a visible banner');
    await page.getByRole('button', { name: /^Show details: Unverified restroom/ }).click();
    check(await text(page, 'hasn’t confirmed this restroom yet'), 'the compact banner opens to explain what unverified means');
    check(await text(page, 'No community ratings yet'), 'unrated says "No community ratings yet"');
    check(!/\b0(\.0)? ?\/ ?5\b/.test(await page.locator('body').innerText()), 'a missing rating is never shown as 0');
    const g2 = await factGroups(page);
    check(JSON.stringify(g2) === JSON.stringify({ access: [], amenities: [], more: ['Key requirement not reported', 'Purchase requirement not reported', 'Fee not reported', 'Wheelchair access not reported', 'Gender-neutral not reported', 'Baby changing not reported', 'Hot water not reported', 'Cold water not reported'] }), 'a place with nothing reported lists every fact as not reported (none becomes a restriction, an amenity or a "No")', JSON.stringify(g2));
    const body = await page.locator('body').innerText();
    check(!/\bNo (key|purchase|fee|baby|hot|cold)\b|\bNot (wheelchair|gender)/.test(body), 'D3: no unknown feature is ever written as a negative');
    await openDisclosure(page, 'About these details');
    check(await text(page, 'Unverified: Open Stall has not confirmed this restroom yet.'), 'provenance states the unverified status');
    check(await text(page, '“Not reported” means unknown, not “no”'), 'provenance explains unknown vs no');
    await page.screenshot({ path: join(SHOTS, 'narrow-2-detail-sparse.png'), fullPage: true });
    // large text at the narrowest width: labels wrap, nothing clips or scrolls sideways
    await page.setViewportSize({ width: 320, height: 700 });
    await page.evaluate((k) => { for (const el of document.querySelectorAll('body *')) { const c = getComputedStyle(el); if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) { el.style.fontSize = `${parseFloat(c.fontSize) * k}px`; if (c.lineHeight !== 'normal') el.style.lineHeight = `${parseFloat(c.lineHeight) * k}px`; } } }, 1.6);
    await page.waitForTimeout(300);
    // The page content (the main region) must not overflow. The map's internal tile panes are clipped by the map container (overflow hidden), so only the container itself is measured. The tab bar's labels are capped on real devices with maxFontSizeMultiplier;
    // a browser CSS emulation like this one cannot honor that cap, so the bar is excluded from this measurement.
    const bigOverflow = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('[role="main"], [role="main"] *')].filter((e) => !e.closest('.leaflet-container') || e.classList.contains('leaflet-container')).map((e) => e.getBoundingClientRect().right - window.innerWidth)));
    check(bigOverflow <= 1, 'D3: at 320 px with 1.6x text (emulated) the feature labels wrap and the page content does not scroll sideways', String(bigOverflow));
    await page.screenshot({ path: join(SHOTS, 'narrow-d3-detail-large-text.png'), fullPage: true });
    await ctx.close();
  }

  // 2b. D3 truth-table ends: everything known present, everything confirmed absent
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/location/${PRESENT}`);
    await text(page, 'All Present Restroom');
    const gp = await factGroups(page);
    check(JSON.stringify(gp) === JSON.stringify({ access: ['Key required', 'Purchase required', 'Fee to use'], amenities: ['Wheelchair accessible', 'Gender-neutral', 'Baby changing available', 'Hot water available', 'Cold water available'], more: [] }), 'every fact known present reads as present (a key or fee is a restriction, never listed as an amenity)', JSON.stringify(gp));
    await page.screenshot({ path: join(SHOTS, 'narrow-d3-detail-present.png'), fullPage: true });
    await page.goto(`${base}/location/${ABSENT}`);
    await text(page, 'All Absent Restroom');
    const ga = await factGroups(page);
    check(JSON.stringify(ga) === JSON.stringify({ access: ['No key needed', 'No purchase required', 'No fee to use'], amenities: [], more: ['Not wheelchair accessible', 'Not gender-neutral', 'No baby changing', 'No hot water', 'No cold water'] }) , 'every fact confirmed absent reads as absent, and only then', JSON.stringify(ga));
    await page.screenshot({ path: join(SHOTS, 'narrow-d3-detail-absent.png'), fullPage: true });
    await ctx.close();
  }

  // 3. Wide layout: facts and actions side by side
  {
    const { ctx, page } = await newPage({ width: 1280, height: 900 });
    await page.goto(`${base}/location/${RICH}`);
    check(await text(page, 'Cody Library Restroom'), 'wide detail loads');
    const access = await page.getByRole('button', { name: 'More details', exact: true }).boundingBox(); const nav = await page.getByRole('button', { name: 'Map and travel mode', exact: true }).boundingBox();
    check(access && nav && nav.x > access.x + 300, 'on wide screens the actions column sits beside the facts', JSON.stringify({ access, nav }));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 1, 'no horizontal scroll on wide screens');
    await page.screenshot({ path: join(SHOTS, 'wide-1-detail.png'), fullPage: true });
    await ctx.close();
  }

  // 4. Load states and recovery
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/location/${BROKEN}`);
    check(await text(page, 'We couldn’t load this restroom.'), 'a server failure explains itself');
    check((await page.getByRole('alert').count()) >= 1, 'the failure is announced as an alert');
    ROWS[BROKEN] = { ...ROWS[SPARSE], id: BROKEN, name: 'Recovered Restroom' };
    // make the mock succeed for BROKEN from now on
    const origPath = '/rest/v1/rpc/get_public_location';
    await page.route(`**${origPath}`, (route) => route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify([ROWS[BROKEN]]) }));
    await button(page, 'Try again').click();
    check(await text(page, 'Recovered Restroom'), 'Try again recovers without leaving the page');
    await page.unroute(`**${origPath}`);
    await page.goto(`${base}/location/${GONE}`);
    check(await text(page, 'This restroom isn’t available.'), 'an unknown restroom says it is not available');
    await button(page, 'Find nearby restrooms').click();
    check(await text(page, 'Find the nearest restroom'), 'the missing-restroom state links back to discovery');
    await page.goto(`${base}/location/not-a-uuid`);
    check(await text(page, 'This restroom link isn’t valid.'), 'an invalid link is explained');
    check((await button(page, 'Find nearby restrooms').count()) === 1, 'the invalid-link state offers a way back');
    await ctx.close();
  }

  // 5. Signed-out boundary and sign-in return
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/location/${RICH}`);
    await openDisclosure(page, 'Save, rate or report');
    check(await text(page, 'Sign in to continue'), 'signed-out detail explains the sign-in requirement (under Save, rate or report)');
    check(await text(page, 'Finding restrooms never needs an account'), 'the explanation says discovery needs no account');
    check((await button(page, 'Save to favorites').count()) === 0 && (await button(page, 'Save rating').count()) === 0, 'rating and favorites are not offered signed out');
    await button(page, 'Report a problem').click();
    check(await text(page, 'Sign in to report a problem'), 'Report a problem explains the sign-in requirement when signed out');
    await button(page, 'Sign in or create account').click();
    check((await urlSettled(page)).includes('next=%2Freport%3Fid%3D' + RICH) || (await urlSettled(page)).includes('next=/report?id=' + RICH), 'the report destination is carried through sign-in', (await urlSettled(page)));
    check((await button(page, 'Back').count()) === 1, 'D3: the sign-in screen opened from a restroom flow has a visible Back');
    await button(page, 'Back').click();
    check(await text(page, 'Sign in to report a problem'), 'D3: Back from sign-in returns to the screen that asked for it (no back trap)');
    await button(page, 'Sign in or create account').click();
    await page.getByLabel('Email', { exact: true }).fill(USER.email);
    await page.getByLabel('Password', { exact: true }).fill(GOOD_PW);
    await button(page, 'Sign in').click();
    check(await text(page, 'What’s wrong with'), 'after sign-in the user lands on the report form for that restroom');
    check((await urlSettled(page)).includes('/report'), 'the report URL is preserved', (await urlSettled(page)));
    await button(page, 'Back').click();
    check((await urlSettled(page)).includes('/location/') && await text(page, 'Cody Library Restroom'), 'D3: Back from the report form after signing in returns to the restroom, not to a stale sign-in or report prompt', (await urlSettled(page)));
    await page.goto(`${base}/location/${RICH}`);
    await openDisclosure(page, 'Save, rate or report');
    await button(page, 'Suggest a correction').click();
    check((await urlSettled(page)).includes('/contribute') && (await urlSettled(page)).includes(RICH), 'Suggest a correction opens the correction form for this restroom', (await urlSettled(page)));
    await ctx.close();
  }

  // 6. Signed-in actions: validation, double tap, server and auth failures
  {
    const { ctx, page } = await newPage();
    await signIn(page, `/location/${RICH}`);
    await openDisclosure(page, 'Save, rate or report');
    check(await text(page, 'Save to favorites'), 'signing in returns to the restroom with actions unlocked');
    check((await page.getByText('Sign in to continue').count()) === 0, 'the sign-in banner goes away once signed in');

    await button(page, 'Save rating').click();
    check(await text(page, 'Choose a rating from 1 to 5.') && count('/submit_review') === 0, 'rating is validated before any request');
    check((await page.getByRole('alert').filter({ hasText: 'Choose a rating' }).count()) === 1, 'the validation message is announced');

    fail = 'server';
    await page.getByRole('radio', { name: '4 stars', exact: true }).click();
    await button(page, 'Save rating').click();
    check((await page.getByRole('alert').filter({ hasText: /./ }).first().waitFor({ state: 'visible' }).then(() => true, () => false)), 'a server failure on rating is announced');
    check(acct.reviews === 0 && (await button(page, 'Save rating').isEnabled()), 'a failed save writes nothing and can be retried');
    check((await page.getByText('Thanks. Your rating was saved.').count()) === 0, 'no success message after a failure');
    fail = 'auth';
    await button(page, 'Save rating').click();
    check((await page.getByRole('alert').first().waitFor({ state: 'visible' }).then(() => true, () => false)) && acct.reviews === 0, 'an expired session is reported and nothing is written');
    fail = 'none';

    delay = 500;
    await page.getByRole('checkbox', { name: 'Clean', exact: true }).click();
    await doubleActivate(page, 'Save rating');
    check(await text(page, 'Thanks. Your rating was saved.'), 'the rating saves once the server recovers');
    check(acct.reviews === 1, 'a same-tick double activation sends exactly one rating', `${acct.reviews}`);
    check(acct.review?.rating === 4 && acct.review.observations.join() === 'clean', 'the rating and observation are what the user picked');

    const before = acct.favoritesAdds;
    await doubleActivate(page, 'Save to favorites');
    check(await text(page, 'Saved to favorites.'), 'favorite saved');
    check(acct.favoritesAdds === before + 1, 'a same-tick double activation adds the favorite once', `${acct.favoritesAdds - before}`);
    delay = 0;
    await button(page, 'Check in').click();
    check(await text(page, 'Checked in. Thanks!') && acct.checkins === 1, 'check-in works with location granted');
    await page.screenshot({ path: join(SHOTS, 'narrow-3-detail-signed-in.png'), fullPage: true });
    await ctx.close();
  }

  // 6b. Lost responses: the server RECORDED the write but the answer never arrived
  {
    acct.favorite = false; acct.review = null;
    const { ctx, page } = await newPage();
    await signIn(page, `/location/${RICH}`);
    await openDisclosure(page, 'Save, rate or report');
    await text(page, 'Save to favorites');
    // rating
    await page.getByRole('radio', { name: '2 stars', exact: true }).click();
    const rev0 = acct.reviews; const rq0 = count('/submit_review');
    lose = { fn: 'submit_review', times: 1 };
    await page.getByRole('button', { name: /^(Save rating|Update my rating)$/ }).click();
    check(await page.getByRole('alert').filter({ hasText: /couldn’t confirm whether your rating was saved/ }).first().waitFor({ state: 'visible' }).then(() => true, () => false), 'a lost rating response is reported as unconfirmed');
    check(acct.reviews === rev0 + 1, 'the mock really did record the rating');
    await page.waitForTimeout(1200);
    check(count('/submit_review') === rq0 + 1, 'no automatic retry of the rating', `${count('/submit_review') - rq0}`);
    check((await page.getByText('Thanks. Your rating was saved.').count()) === 0 && !/nothing was saved/i.test(await page.locator('body').innerText()), 'no success claim and no "nothing was saved" claim');
    check((await page.getByRole('radio', { name: '2 stars', exact: true }).getAttribute('aria-checked')) === 'true', 'the chosen rating stays selected');
    // favorite
    const fq0 = count('/add_favorite');
    lose = { fn: 'add_favorite', times: 1 };
    await button(page, 'Save to favorites').click();
    check(await page.getByRole('alert').filter({ hasText: /couldn’t confirm whether your favorite was saved/ }).first().waitFor({ state: 'visible' }).then(() => true, () => false), 'a lost favorite response is reported as unconfirmed');
    await page.waitForTimeout(1200);
    check(count('/add_favorite') === fq0 + 1, 'no automatic retry of the favorite');
    await ctx.close();
  }

  // 7. Report flow
  {
    const { ctx, page } = await newPage();
    await signIn(page, `/report?id=${RICH}&name=Cody%20Library%20Restroom`);
    check(await text(page, 'What’s wrong with Cody Library Restroom?'), 'report names the restroom');
    check(await text(page, 'means permanently closed or removed'), 'report explains permanent closure vs temporary');
    await button(page, 'Send report').click();
    check(await text(page, 'Choose what’s wrong.') && acct.reports.length === 0, 'report needs an issue and sends nothing without one');
    const group = page.getByRole('radiogroup', { name: 'What’s wrong' });
    // CI showed this key press occasionally not taking effect (twice, identical signature; never locally). Wait for the RESULT instead of racing it:
    // pressing ArrowDown from the first radio always selects the second one, so repeating the press from the first radio is idempotent.
    const first = group.getByRole('radio').first();
    const wrong = group.getByRole('radio', { name: 'It’s in the wrong place' });
    for (let i = 0; i < 3; i++) {
      await first.focus();
      await page.keyboard.press('ArrowDown');
      if (await wrong.waitFor({ state: 'visible' }).then(() => page.waitForFunction(() => [...document.querySelectorAll('[role="radio"]')].some((r) => /wrong place/.test(r.getAttribute('aria-label') ?? r.textContent ?? '') && r.getAttribute('aria-checked') === 'true'), null, { timeout: 3000 }).then(() => true, () => false))) break;
    }
    check((await group.getByRole('radio', { name: 'It’s in the wrong place' }).getAttribute('aria-checked')) === 'true', 'arrow keys choose the report issue');
    await page.getByLabel('Add a note (optional)', { exact: true }).fill('see http://spam.example');
    await button(page, 'Send report').click();
    check(await text(page, 'links, email addresses or phone numbers') && acct.reports.length === 0, 'links in the note are rejected before sending');
    await page.getByLabel('Add a note (optional)', { exact: true }).fill('The pin is on the wrong side of the building');
    fail = 'server';
    await button(page, 'Send report').click();
    check((await page.getByRole('alert').first().waitFor({ state: 'visible' }).then(() => true, () => false)) && acct.reports.length === 0, 'a server failure keeps the form and sends nothing');
    check((await page.getByLabel('Add a note (optional)', { exact: true }).inputValue()).includes('wrong side'), 'the typed note survives a failed send');
    fail = 'none';
    const rep0 = acct.reports.length; const rpq0 = count('/submit_report');
    lose = { fn: 'submit_report', times: 1 };
    await button(page, 'Send report').click();
    check(await page.getByRole('alert').filter({ hasText: /couldn’t confirm whether your report was sent/ }).first().waitFor({ state: 'visible' }).then(() => true, () => false), 'a lost report response is reported as unconfirmed');
    check(acct.reports.length === rep0 + 1, 'the mock really did record the report');
    await page.waitForTimeout(1200);
    check(count('/submit_report') === rpq0 + 1 && !/nothing was sent|wasn’t sent/i.test(await page.locator('body').innerText()), 'no automatic retry and no false "nothing was sent" claim');
    check((await page.getByLabel('Add a note (optional)', { exact: true }).inputValue()).includes('wrong side'), 'the typed note survives an unconfirmed send');
    acct.reports.length = 0;
    fail = 'none'; delay = 400;
    await doubleActivate(page, 'Send report');
    check(await text(page, 'Thanks. A person will take a look.'), 'report succeeds after the failure');
    check(acct.reports.length === 1, 'a same-tick double activation sends exactly one report', `${acct.reports.length}`);
    check(acct.reports[0].p_issue === 'wrong_location', 'the report carries the chosen issue');
    delay = 0;
    await page.screenshot({ path: join(SHOTS, 'narrow-4-report-sent.png'), fullPage: true });
    await ctx.close();
  }

  // 8. Privacy and boundaries
  {
    const pub = requests.filter((r) => r.path.endsWith('/get_public_location'));
    check(pub.length > 0 && pub.every((r) => r.auth === `Bearer ${ANON}` || r.auth === null), 'public restroom reads never carry the user token');
    check(!requests.some((r) => r.path.endsWith('/get_public_location') && r.auth === `Bearer ${JWT}`), 'no public read used the signed-in session');
    check(external.length === 0, 'the app made no request outside the local mock', external.slice(0, 3).join(', '));
  }
} catch (e) {
  console.error('E2E error:', e);
  failures++;
} finally {
  await browser.close();
  mock.close();
  app.close();
}
console.log(`\n${passed} passed, ${failures} failed.`);
process.exit(failures ? 1 : 0);
