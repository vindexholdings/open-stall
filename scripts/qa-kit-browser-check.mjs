#!/usr/bin/env node
// Drives the REAL app (Expo web export, headless Chromium) against the QA mock to prove the kit's documented journeys are
// reproducible: a real loading state (delayMs on a public read), the UNFILTERED empty state (empty mode), the FILTERED empty
// state (Baby changing; no fixture has it), and the expired-session control (/__qa/expire). Browser evidence only; native
// runtime is not exercised. Contacts nothing but the local mock.   npm run qa:browsercheck
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, existsSync, mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';
import { refuseIfEnvFiles } from './qa-env-guard.mjs';
import { expoArgv } from './qa-expo.mjs';
import { buildQaEnv } from './qa-env.mjs';
import { startQaMock } from './qa-mock-server.mjs';

const root = new URL('..', import.meta.url).pathname;
if (refuseIfEnvFiles(join(root, 'apps/mobile'))) process.exit(3);
const PORT = 54801;
const mock = await startQaMock({ port: PORT, host: '127.0.0.1' });
const U = mock.url;
const post = (path, body) => fetch(`${U}${path}`, { method: 'POST', body: JSON.stringify(body ?? {}) });

function findChrome() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const base = '/opt/pw-browsers';
  if (existsSync(base)) for (const d of readdirSync(base).sort().reverse()) for (const rel of ['chrome-linux/headless_shell', 'chrome-linux/chrome']) if (existsSync(join(base, d, rel))) return join(base, d, rel);
  for (const app of ['Google Chrome', 'Chromium']) for (const home of ['', process.env.HOME ?? '']) { const p = `${home}/Applications/${app}.app/Contents/MacOS/${app}`; if (existsSync(p)) return p; }
  for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) { const r = spawnSync('which', [n], { encoding: 'utf8' }); if (r.status === 0) return r.stdout.trim(); }
  throw new Error('No Chrome/Chromium found (set CHROME_BIN).');
}

const out = process.env.QA_BROWSERCHECK_REUSE_BUILD ?? mkdtempSync(join(tmpdir(), 'open-stall-qa-browser-'));
if (!existsSync(join(out, 'index.html'))) {
  const [expoBin, ...expoRest] = expoArgv(['export', '--clear', '--platform', 'web', '--output-dir', out]);
  execFileSync(expoBin, expoRest, {
    cwd: join(root, 'apps/mobile'), stdio: 'inherit',
    env: buildQaEnv(process.env, U), // the launcher's own environment (provider flags forced off even if this shell sets them)
  });
}
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.ttf': 'font/ttf' };
const app = createServer((req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  let f = join(out, p);
  if (!f.startsWith(out) || !existsSync(f) || statSync(f).isDirectory()) f = join(out, 'index.html');
  res.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f));
});
await new Promise((r) => app.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${app.address().port}`;

let passed = 0, failures = 0;
const check = (ok, name, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`); if (ok) passed++; else failures++; };
const browser = await chromium.launch({ executablePath: findChrome(), args: ['--no-sandbox', '--disable-gpu', '--no-proxy-server'] });
const external = [];
const open = async (path = '/') => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['geolocation'], geolocation: { latitude: 44.5263, longitude: -109.0565, accuracy: 10 } });
  await ctx.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.hostname === '127.0.0.1' || u.protocol === 'data:') return route.continue(); external.push(u.href); return route.abort(); });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  await page.goto(base + path);
  return { ctx, page };
};
const seen = (page, t, timeout = 15000) => page.getByText(t, { exact: false }).filter({ visible: true }).first().waitFor({ state: 'visible', timeout }).then(() => true, () => false);
const gone = (page, t, timeout = 15000) => page.getByText(t, { exact: false }).filter({ visible: true }).first().waitFor({ state: 'hidden', timeout }).then(() => true, () => false);
const LOCATE = /find nearest restroom/i;
const locate = async (page) => { await page.getByRole('button', { name: LOCATE }).first().click().catch(() => {}); };

try {
  // 1. a REAL loading state: the public nearby read is delayed 3 s, the app shows its loading banner, then the results
  await post('/__qa/mode', { delayMs: 3000, delayFn: 'nearby_locations', delayTimes: 1 });
  let { ctx, page } = await open();
  await locate(page);
  const t0 = Date.now();
  await seen(page, 'Looking for restrooms', 2500);
  await page.waitForTimeout(Math.max(0, 1800 - (Date.now() - t0)));
  check(await seen(page, 'Looking for restrooms', 300) && !(await seen(page, 'QA Library Restroom', 300)), 'loading: after ~1.8 s of a 3 s delayed public read the app still shows "Looking for restrooms…" and no results yet');
  check(await seen(page, 'QA Library Restroom', 12000) && await gone(page, 'Looking for restrooms', 5000), 'loading: results replace the loading banner when the read completes');
  await ctx.close();

  if (process.env.QA_LAYOUT) {
    const before = process.env.QA_LAYOUT === 'before';
    const dir = process.env.QA_ARTIFACT_DIR || join(root, 'docs/evidence/pr20', before ? 'before' : 'after');
    mkdirSync(dir, { recursive: true });
    for (const [width,height,scale] of [[390,844,1],[320,568,1],[390,844,2],[1100,800,1]]) {
      for (const view of ['home','map']) {
        await post('/__qa/reset');
        ({ctx,page} = await open());
        await page.setViewportSize({width,height});
        await locate(page);
        const card = page.getByTestId('place-card');
        await card.waitFor();
        if (view === 'map') {
          await page.getByRole('radio',{name:'Map',exact:true}).click();
          const pins = page.locator('#nearby-map path.leaflet-interactive');
          await pins.nth(1).waitFor();
          if (!before) {
            const boxes = await pins.evaluateAll(nodes => nodes.map(el => {
              const r = el.getBoundingClientRect();
              return { width: r.width, height: r.height, x: r.x + r.width/2, y: r.y + r.height/2 };
            }));
            check(boxes.length === 4 && boxes.every(b => b.width >= 44 && b.height >= 44), width+' map pin targets');
            check(Math.hypot(boxes[0].x-boxes[1].x,boxes[0].y-boxes[1].y) >= 44, width+' closest pin clears the second pin');
            await pins.nth(1).click();
          } else await pins.nth(1).dispatchEvent('click');
          await card.getByText(/QA Park/).first().waitFor();
        }
        await page.waitForTimeout(450);
        if (scale === 2) await page.evaluate(() => {
          const nodes = [...document.querySelectorAll('body *')].filter(el => el.matches('input') || [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
          const sizes = nodes.map(el => [el,parseFloat(getComputedStyle(el).fontSize),parseFloat(getComputedStyle(el).lineHeight)]);
          for (const [el,size,line] of sizes) { el.style.fontSize = size*2+'px'; if (line) el.style.lineHeight = line*2+'px'; }
        });
        await page.waitForTimeout(350);
        const button = card.getByRole('button',{name:/^Navigate in /});
        const b = await button.boundingBox(), c = await card.boundingBox();
        const search = await page.getByLabel('Search these restrooms').boundingBox();
        const hit = await button.evaluate(el => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        });
        const tag = view+'-'+width+'-'+scale+'x';
        console.log(tag, 'Navigate', b.y+b.height,'card',c.y+c.height,'search',search.y,'hit',hit);
        await page.screenshot({path:join(dir,tag+'.png')});
        if (!before) {
          check(await card.getByTestId('listing-hours').evaluate(el =>
            el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1),
            tag+' hours fit without clipping');
          const hours = await card.getByTestId('listing-hours').innerText();
          check(view === 'map' ? hours === 'Hours unknown' : hours.includes('06:00-22:00') && hours.includes('Access unconfirmed'), tag+' schedule provenance');
          if (view === 'home') {
            const correction = page.getByRole('button',{name:'Correct amenities',exact:true}).first();
            check(await correction.count() === 1 && (await correction.boundingBox()).height >= 44 && await page.getByRole('button',{name:/Amenities Correct|Check in & confirm|All correct/i}).count() === 0, tag+' correction only');
            const inventory = card.getByRole('listitem');
            check(await inventory.count() === 8 && (await inventory.allInnerTexts()).every(t => /Yes|No|Unknown/.test(t)), tag+' eight visible state words');
          }
          check(hit && b.y>=0 && b.y+b.height <= search.y-6 && b.height>=44,tag+' Navigate clears overlays');
          if (view==='map') check(c.y+c.height<=search.y-6, tag+' entire selection visible');
        }
        if (!before && scale === 2) {
          check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1),tag+' no horizontal page overflow');
          await button.click({trial:true});
        }
        await ctx.close();
      }
    }
    if (!before) {
      await post('/__qa/reset');
      ({ctx,page} = await open());
      await page.setViewportSize({width:320,height:568});
      await page.route(U + '/rest/v1/rpc/nearby_locations*', async route => {
        if (route.request().method() !== 'POST') return route.fallback();
        const response = await route.fetch();
        const [first] = await response.json();
        const json = Array.from({length:12}, (_,i) => ({
          ...first, id:first.id.slice(0,-3)+String(101+i), name:'Crowded '+(i+1),
          latitude:first.latitude+i*0.00001
        }));
        await route.fulfill({response,json});
      });
      await locate(page);
      await page.getByTestId('place-card').waitFor();
      await page.getByRole('radio',{name:'Map',exact:true}).click();
      const badges = page.locator('#nearby-map .stall-number');
      await badges.nth(11).waitFor({state:'attached'});
      const count = await badges.evaluateAll(nodes => nodes.filter(n => !n.getClientRects().length).length);
      check(count > 0 && await page.locator('#nearby-map .pin-overflow').innerText() === count+' more in list', 'crowded map counts overflow');
      await page.getByRole('button',{name:/^Select pin 12,/}).press('Enter');
      await badges.nth(11).waitFor();
      check(await badges.nth(11).evaluate(n => !!n.style.outline), 'overflow selection gets a visible outlined pin');
      check(await page.locator('#nearby-map .pin-overflow').evaluate(el => {
        const r = el.getBoundingClientRect();
        const map = el.parentElement.getBoundingClientRect();
        return r.left >= map.left && r.right <= map.right - 12 &&
          [...el.parentElement.querySelectorAll('path.leaflet-interactive')].every(pin =>
            !pin.getClientRects().length || pin.getBoundingClientRect().top >= r.bottom);
      }), 'overflow notice clears rounded corners and visible pin targets');
      await page.locator('#nearby-map').screenshot({path:join(dir,'crowded-selection.png')});
      await ctx.close();
    }
    await post('/__qa/reset');
  }
  // Real browser, device-only storage and server fixture. Never use a live project for evidence.
  await post('/__qa/reset');
  ({ ctx, page } = await open());
  const dir = process.env.QA_ARTIFACT_DIR || join(root, 'docs/evidence/approved-ui');
  const capture = async name => {
    if (process.env.QA_CAPTURE_UI !== '1') return;
    mkdirSync(dir, { recursive: true });
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(dir, name + '.png') });
    if (['home', 'map', 'profile'].includes(name)) {
      const original = page.viewportSize();
      await page.setViewportSize({ width: original.width, height: 1440 });
      await page.waitForTimeout(350);
      await page.screenshot({ path: join(dir, name + '-extended.png') });
      await page.setViewportSize(original);
    }
  };
  const action = name => page.getByRole('button', { name, exact: true });
  const nearest = () => page.getByTestId('place-card').getByRole('link', {name: /^QA /});
  await locate(page);
  await nearest().waitFor();
  await capture('home');
  await action('Show filters').click();
  await page.getByRole('checkbox', { name: 'Remember filters on this device' }).click();
  await page.getByRole('checkbox', { name: 'Wheelchair accessible' }).click();
  await action('Apply filters').click();
  await page.getByLabel('Search these restrooms').fill('trail');
  await page.reload();
  await locate(page);
  await nearest().waitFor();
  check(await action('Show filters, 1 active').count() === 1 && await page.getByLabel('Search these restrooms').inputValue() === '', 'applied filter survives reload without search text');
  if (process.env.QA_LAYOUT !== 'before') {
    await action('Sort: Distance + My Filters').click();
    await action('Distance').click();
    await action('Show filters').waitFor();
    check(await page.evaluate(() => !!localStorage.getItem('open-stall:device-filters:v1')), 'distance-only mode retains saved preferences');
    await action('Sort: Distance').click();
    await action('My Filters').click();
    await action('Show filters, 1 active').waitFor();
    await action('Sort: My Filters').click();
    await action('Distance + My Filters').click();
  }
  await action('Show filters, 1 active').click();
  await page.getByRole('checkbox', { name: 'Remember filters on this device' }).click();
  await action('Clear').click();
  await action('Apply filters').click();
  await page.reload();
  await locate(page);
  await nearest().waitFor();
  check(await action('Show filters').count() === 1 && await page.evaluate(() => !localStorage.getItem('open-stall:device-filters:v1')), 'forgetting preferences removes the saved key');
  await page.getByRole('radio', { name: 'Map', exact: true }).click();
  await action('Select pin 2, QA Park Pavilion (unverified, all facts unknown)').click();
  check(/QA Park/.test(await nearest().innerText()), 'numbered selector changes pin card');
  await page.getByRole('button', { name: /Select pin 1,/ }).click();
  await page.evaluate(() => document.querySelector('[role="main"]').parentElement.parentElement.scrollTop = 0);
  await capture('map');
  await nearest().click();
  await action('Ratings & reviews').waitFor();
  const profileUrl = page.url();
  await capture('profile');
  await action('Ratings & reviews').click();
  await action('Sign in or create account').waitFor();
  check(await seen(page,'12 community ratings') && await action('Save rating').count() === 0, 'public ratings read without account, write requires sign-in');
  await capture('reviews');
  await ctx.close();

  // 2. filtered-empty (data exists, a filter excludes all of it): Baby changing, no fixture has it
  await post('/__qa/mode', {});
  ({ ctx, page } = await open());
  await locate(page);
  check(await seen(page, 'QA Library Restroom'), 'results are listed before any filter is applied');
  await page.getByRole('button', { name: /show filters/i }).click().catch(() => {});
  await page.getByRole('checkbox', { name: 'Baby changing', exact: true }).click();
  await page.getByRole('button', { name: 'Apply filters' }).click();
  check(await seen(page, 'No restrooms match your filters') && !(await seen(page, 'No restrooms within', 1500)), 'filtered-empty: "No restrooms match your filters" (not the nothing-nearby message)');
  await ctx.close();

  // 3. unfiltered-empty (the server has nothing): a different message
  await post('/__qa/mode', { empty: true });
  ({ ctx, page } = await open());
  await locate(page);
  check(await seen(page, 'No restrooms within') && !(await seen(page, 'No restrooms match your filters', 1500)), 'unfiltered-empty: "No restrooms within ... yet" (not the filter message)');
  await ctx.close();

  // 4. expired session: sign in as the QA user, expire every token, the next account call must NOT look like success
  await post('/__qa/reset');
  ({ ctx, page } = await open('/auth/sign-in'));
  await page.getByLabel('Email', { exact: false }).first().waitFor({ state: 'visible' });
  { // tester access: the QA build says exactly which synthetic account to use, offers no provider that cannot work, and a wrong password is refused
    const signInBody = async () => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    const tb = await signInBody();
    check(/QA test build/.test(tb) && tb.includes('qa.user@open-stall.test') && tb.includes('correct horse battery') && /not a real account/i.test(tb), 'tester access: the sign-in screen shows the synthetic QA account and says it is not real', tb.slice(0, 260));
    check((await page.getByRole('button', { name: 'Continue with Google' }).count()) === 0 && /Google or Apple isn’t available in this build yet/.test(tb), 'tester access: no Google/Apple button in the QA build (the note says so; email and password is the path)');
    await page.getByLabel('Email', { exact: false }).first().fill('qa.user@open-stall.test');
    await page.getByLabel('Password', { exact: false }).first().fill('wrong password here');
    await page.getByRole('button', { name: /^sign in$/i }).first().click();
    await page.waitForTimeout(1500);
    const wrong = await signInBody();
    check(/email or password|incorrect|invalid|couldn.t sign/i.test(wrong) && !/Signed in as/i.test(wrong) && (await page.getByLabel('Email', { exact: false }).count()) > 0, 'tester access: a wrong password is refused with a message and the sign-in form stays (no session)', wrong.slice(0, 220));
  }
  await page.getByLabel('Email', { exact: false }).first().fill('qa.user@open-stall.test');
  await page.getByLabel('Password', { exact: false }).first().fill('correct horse battery');
  await page.getByRole('button', { name: /^sign in$/i }).first().click();
  await page.waitForTimeout(1500);
  const before = (await (await fetch(`${U}/__qa/state`)).json()).logins;
  check(before >= 1, 'the QA account signs in through the app against the mock', `logins ${before}`);
  await page.goto(profileUrl);
  if (process.env.QA_LAYOUT !== 'before') {
    await action('Correct amenities').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox',{name:/not inside a private home/}).waitFor();
    check(await dialog.getByRole('radiogroup').count() === 8, 'all eight amenity questions in one dialog');
    for (const name of ['Cold water','Hot water']) {
      await dialog.getByRole('radiogroup',{name,exact:true}).getByRole('radio',{name:'Yes',exact:true}).click();
    }
    await dialog.getByRole('checkbox',{name:/not inside a private home/}).click();
    if (process.env.QA_LAYOUT) await page.screenshot({path:join(process.env.QA_ARTIFACT_DIR || join(root, 'docs/evidence/pr20/after'), 'corrections.png')});
    await action('Send for review').click();
    await action('Done').waitFor();
    const edits = (await (await fetch(U+'/__qa/state')).json()).edits;
    check(edits.length===1 && edits[0].p_attested && edits[0].p_proposed.has_cold_water && edits[0].p_proposed.has_hot_water && Object.keys(edits[0].p_proposed).length===2,'one attested edit with only changed fields');
    await action('Done').click();
  }

  await action('Ratings & reviews').click();
  const rating = page.getByRole('radiogroup', { name: 'Rating', exact: true }).getByRole('radio');
  await rating.nth(3).click();
  await capture('rate');
  await action('Save rating').click();
  await action('Update my rating').waitFor();
  await page.reload();
  await action('Update my rating').waitFor();
  check(await rating.nth(3).isChecked(), 'saved rating reloaded from the account RPC');
  await rating.nth(4).click();
  await action('Update my rating').click();
  check(await seen(page,'Your rating was saved'), 'rating update succeeds');
  await action('Remove my rating').click();
  await action('Save rating').waitFor();
  check(await seen(page,'Your rating was removed'), 'rating removed');
  await post('/__qa/expire');
  await page.goto(`${base}/favorites`);
  await page.waitForTimeout(2500);
  const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  const st = await (await fetch(`${U}/__qa/state`)).json();
  console.log(`INFO after expire, /favorites shows: ${body.slice(0, 220)}`);
  check(/sign in again/i.test(body) && !/No favorites yet/i.test(body) && st.calls.list_my_favorites >= 1, 'expired session: the app asks to sign in again and does not show an empty-but-fine favorites list', body.slice(0, 200));
  await ctx.close();
  check(external.length === 0, 'no request left localhost (tiles, Leaflet and the backend all came from the mock)', external.join(', '));
} catch (e) {
  console.error('QA browser check error:', e); failures++;
} finally {
  await browser.close(); app.close(); await mock.close();
}
console.log(`\n${passed} passed, ${failures} failed.`);
process.exit(failures ? 1 : 0);
