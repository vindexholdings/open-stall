#!/usr/bin/env node
// OS-BETA-LEGAL-PREP-01 (BR-6): real-browser test of the read-only Privacy / Terms / Community Guidelines pages.
// Proves, against the real Expo web export: the three pages are reachable from Settings and from the create-account screen and by direct URL
// (anonymously), each states that its approved text is NOT available, an unknown page shows a safe fallback with a usable Back, the pages are
// inert (no Agree/Accept control, no form field, no stored consent, cookie or identifier, no request), keyboard / 44 px / 320 / 390 / 200% text work,
// and discovery and the account forms are not blocked. Contacts no real service: every non-loopback request is aborted and every request to the
// (unused) local backend URL is answered 404 and recorded. Subprocess environments are an explicit allowlist plus a disposable HOME (ux-detail-env.mjs,
// environment hygiene, not an OS sandbox).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';
import { buildQaEnv } from './qa-env.mjs';
import { approvedChromePath, browserEnv, buildCleanEnv, makeTempHome } from './ux-detail-env.mjs';

const root = new URL('..', import.meta.url).pathname;
const SHOTS = join(root, 'docs/evidence/legal');
const BACKEND_PORT = 54822; // nothing listens here; Playwright answers it
const HOME_DIR = makeTempHome();
const reuse = process.env.E2E_LEGAL_REUSE_BUILD;
const out = reuse ?? mkdtempSync(join(tmpdir(), 'open-stall-legal-'));
if (!existsSync(join(out, 'index.html'))) {
  execFileSync('npx', ['expo', 'export', '--clear', '--platform', 'web', '--output-dir', out], {
    cwd: join(root, 'apps/mobile'), stdio: 'inherit',
    env: buildCleanEnv(process.env, HOME_DIR, buildQaEnv({}, `http://127.0.0.1:${BACKEND_PORT}`)),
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

let failures = 0; let passed = 0;
const check = (ok, name, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`); if (ok) passed++; else failures++; };
const browser = await chromium.launch({ executablePath: approvedChromePath(), args: ['--no-sandbox', '--disable-gpu', '--no-proxy-server'], env: browserEnv(process.env, HOME_DIR) });
const backendCalls = []; const external = [];
const newPage = async (width = 390, height = 844) => {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.port === String(BACKEND_PORT)) { backendCalls.push(`${route.request().method()} ${url.pathname}`); return route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"not found"}' }); }
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.protocol === 'data:') return route.continue();
    external.push(url.href); return route.abort();
  });
  return { ctx, page: await ctx.newPage() };
};
const textOf = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
const h1 = (page, name) => page.getByRole('heading', { name, level: 1 }).waitFor({ timeout: 30000 });
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const pathOf = (page) => new URL(page.url()).pathname;
const urlSettled = async (p, quietMs = 150, maxMs = 4000) => { const t0 = Date.now(); let last = p.url(); let since = Date.now(); while (Date.now() - t0 < maxMs) { await p.waitForTimeout(25); const u = p.url(); if (u !== last) { last = u; since = Date.now(); } else if (Date.now() - since >= quietMs) break; } return pathOf(p); };
const scaleText = (page, k) => page.evaluate((f) => {
  for (const el of document.querySelectorAll('body *')) {
    const c = getComputedStyle(el);
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) { el.style.fontSize = `${parseFloat(c.fontSize) * f}px`; if (c.lineHeight !== 'normal') el.style.lineHeight = `${parseFloat(c.lineHeight) * f}px`; }
  }
}, k);
// What a page must say about itself. A page "claims approval" if it carries the Approved status word or a version/approval-date statement; a page
// "states unavailable" only if it says so AND claims no approval. Proven below against negative fixtures and a live DOM mutation, so it cannot pass vacuously.
const claimsApproval = (t) => /\bApproved\b|\bVersion \d|approved \d{4}-\d{2}-\d{2}/.test(t);
const statesUnavailable = (t) => /Not available yet/.test(t) && !claimsApproval(t);
const DOCS = [['privacy', 'Privacy'], ['terms', 'Terms'], ['guidelines', 'Community Guidelines']];

try {
  // 1. Settings: compact links, visible status wording, 44 px, keyboard
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/settings`); await h1(page, 'Settings');
    const t = await textOf(page);
    check(/Privacy, terms and guidelines/.test(t) && statesUnavailable(t) && /agree to nothing/.test(t), 'Settings: a "Privacy, terms and guidelines" section that says the pages are not available yet and ask for no agreement', t.slice(0, 400));
    for (const [, title] of DOCS) {
      const b = page.getByRole('button', { name: title, exact: true });
      const box = await b.boundingBox();
      check((await b.count()) === 1 && !!box && box.height >= 44 && box.width >= 44, `Settings: the ${title} link is one button with a 44 px hit area`, JSON.stringify(box));
    }
    await page.screenshot({ path: join(SHOTS, '390-settings-legal.png'), fullPage: true });
    // keyboard: Tab to Privacy, Enter
    let reached = false;
    for (let i = 0; i < 60 && !reached; i++) { await page.keyboard.press('Tab'); reached = await page.evaluate(() => (document.activeElement?.textContent || '').trim() === 'Privacy'); }
    check(reached, 'Settings: Tab reaches the Privacy link');
    await page.keyboard.press('Enter');
    await h1(page, 'Privacy');
    check(pathOf(page) === '/legal/privacy', 'Settings: Enter on Privacy opens /legal/privacy', pathOf(page));
    // The app moves focus to the heading shortly AFTER it renders (a 50 ms timer), so wait for that instead of reading it in the same instant.
    let focused = false;
    for (let i = 0; i < 40 && !focused; i++) { focused = await page.evaluate(() => /Privacy/.test(document.activeElement?.textContent || '') && document.activeElement?.tagName !== 'BODY'); if (!focused) await page.waitForTimeout(100); }
    check(focused, 'the page heading takes focus when the page opens (within 4 s)');
    const before = backendCalls.length;
    const pt = await textOf(page);
    check(/Not available yet/.test(pt) && /has not been provided/.test(pt) && /What is still needed/.test(pt) && /not legal advice/.test(pt), 'Privacy: states it is not available, that text has not been provided, and what is still needed', pt.slice(0, 500));
    check(statesUnavailable(pt), 'Privacy (opened from Settings): the visible status says Not available yet and claims no approval, version or approval date', pt.slice(0, 400));
    await page.screenshot({ path: join(SHOTS, '390-privacy-unavailable.png'), fullPage: true });
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await h1(page, 'Settings');
    check(pathOf(page).endsWith('/settings'), 'Back from a legal page returns to Settings', pathOf(page));
    check(backendCalls.length === before, 'opening a legal page and going Back makes no request', String(backendCalls.length - before));
    await ctx.close();
  }

  // 2. Direct routes, anonymous: each states its status; inert; nothing stored
  for (const [kind, title] of DOCS) {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/legal/${kind}`); await h1(page, title);
    const t = await textOf(page);
    check(statesUnavailable(t) && /nothing here asks you to agree/i.test(t), `/legal/${kind} (anonymous, direct): ${title} states Not available yet, claims no approval, and asks for no agreement`, t.slice(0, 300));
    const statusEl = await page.getByText('Not available yet', { exact: true }).count();
    check(statusEl >= 1, `/legal/${kind}: the status banner itself reads exactly "Not available yet"`, String(statusEl));
    const others = DOCS.filter(([k]) => k !== kind);
    check((await page.getByRole('button', { name: others[0][1], exact: true }).count()) === 1 && (await page.getByRole('button', { name: others[1][1], exact: true }).count()) === 1, `/legal/${kind}: links to the two other pages`);
    const noConsent = (await page.getByRole('checkbox').count()) === 0 && (await page.getByRole('textbox').count()) === 0 && (await page.getByRole('button', { name: /agree|accept|consent|i understand|continue/i }).count()) === 0;
    check(noConsent, `/legal/${kind}: no checkbox, no field, no Agree/Accept/Consent/Continue button`);
    const stored = await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage), cookie: document.cookie }));
    check(!stored.local.some((k) => /legal|consent|terms|privacy|guideline|agree/i.test(k)) && !stored.session.some((k) => /legal|consent|terms|privacy|guideline|agree/i.test(k)) && stored.cookie === '', `/legal/${kind}: nothing stored about consent (no cookie, no local/session storage key)`, JSON.stringify(stored));
    const back = page.getByRole('button', { name: 'Go to nearby restrooms', exact: true });
    check((await back.count()) === 1, `/legal/${kind}: a direct visit has a named safe Back ("Nearby restrooms")`);
    if (kind === 'privacy') { await back.click(); await page.getByRole('button', { name: 'Find Nearest Restroom' }).waitFor({ timeout: 30000 }); check(pathOf(page) === '/', 'direct-visit Back goes to the discovery screen', pathOf(page)); }
    await ctx.close();
  }

  // 2b. The assertion cannot pass vacuously: false approval wording must FAIL it (negative fixtures, then a live DOM mutation of a real page)
  {
    const wrong = ['Privacy Approved Version 2030-01-01 approved 2030-01-01', 'Privacy Not available yet. Approved', 'Privacy Not available yet. Version 3', 'Privacy', 'Privacy Draft, not approved', ''];
    check(wrong.every((t) => !statesUnavailable(t)), 'assertion self-check: approval wording, a missing status and an empty page all FAIL statesUnavailable', JSON.stringify(wrong.map(statesUnavailable)));
    check(statesUnavailable('Privacy Not available yet. The approved text has not been provided.') === true, 'assertion self-check: the honest wording passes it');
    const { ctx, page } = await newPage();
    await page.goto(`${base}/legal/privacy`); await h1(page, 'Privacy');
    check(statesUnavailable(await textOf(page)), 'mutation test: the unmodified live page passes');
    await page.evaluate(() => { for (const el of document.querySelectorAll('*')) if (el.children.length === 0 && el.textContent === 'Not available yet') el.textContent = 'Approved'; });
    const mutated = await textOf(page);
    check(/Approved/.test(mutated) && !statesUnavailable(mutated), 'mutation test: after the visible status is changed to "Approved" the same assertion FAILS on the live page', mutated.slice(0, 200));
    await ctx.close();
  }

  // 3. Index page and the unknown-page fallback
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/legal`); await h1(page, 'Privacy, Terms and Guidelines');
    const t = await textOf(page);
    check(statesUnavailable(t) && DOCS.every(([, title]) => t.includes(title)) && (t.match(/Not available yet/g) ?? []).length >= 4, '/legal: states "Not available yet" for the set and for each of the three pages, and claims no approval', t.slice(0, 300));
    check((await page.getByRole('button', { name: /^Open / }).count()) === 3, '/legal: one Open control per page');
    await page.screenshot({ path: join(SHOTS, '390-legal-index.png'), fullPage: true });
    for (const bad of ['cookies', 'Privacy', 'PRIVACY', '__proto__', 'constructor', 'terms%2F..%2Fprivacy', '%3Cscript%3Ealert(1)%3C%2Fscript%3E']) {
      await page.goto(`${base}/legal/${bad}`); await h1(page, 'That page isn’t available');
      const bt = await textOf(page);
      check(/We couldn’t find that page/.test(bt) && !/alert\(1\)/.test(bt) && (await page.getByRole('button', { name: 'Privacy, Terms and Guidelines', exact: true }).count()) === 1, `/legal/${bad}: a safe fallback with a way to the list (the parameter is never echoed)`, bt.slice(0, 200));
    }
    await page.getByRole('button', { name: 'Privacy, Terms and Guidelines', exact: true }).click();
    await h1(page, 'Privacy, Terms and Guidelines');
    check(pathOf(page) === '/legal', 'the fallback button opens the list', pathOf(page));
    await ctx.close();
  }

  // 4. Create-account area: link present only when creating; account form behaviour untouched; no request
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/auth/sign-in`); await h1(page, 'Sign in');
    check((await page.getByRole('button', { name: 'Privacy, Terms and Guidelines', exact: true }).count()) === 0, 'sign-in mode: no legal link (only the create-account area has it)');
    await page.getByRole('button', { name: 'New here? Create an account' }).click();
    await h1(page, 'Create account');
    const link = page.getByRole('button', { name: 'Privacy, Terms and Guidelines', exact: true });
    const box = await link.boundingBox();
    check((await link.count()) === 1 && !!box && box.height >= 44, 'create-account mode: one "Privacy, Terms and Guidelines" link with a 44 px hit area');
    check((await page.getByRole('checkbox').count()) === 0, 'create-account mode: still no consent checkbox');
    const before = backendCalls.length;
    await page.screenshot({ path: join(SHOTS, '390-signup-legal-link.png'), fullPage: true });
    await link.click(); await h1(page, 'Privacy, Terms and Guidelines');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await h1(page, 'Create account');
    check(pathOf(page) === '/auth/sign-in' && (await page.getByRole('button', { name: 'Create account', exact: true }).count()) === 1, 'Back returns to the create-account form (account behaviour unchanged)', pathOf(page));
    check(backendCalls.length === before, 'following the link and coming back makes no request');
    await ctx.close();
  }

  // 5. Discovery is anonymous and unobstructed
  {
    const { ctx, page } = await newPage();
    await page.goto(`${base}/`); await page.getByRole('button', { name: 'Find Nearest Restroom' }).waitFor({ timeout: 30000 });
    const t = await textOf(page);
    check(pathOf(page) === '/' && !/Privacy|Terms of|Agree|Accept/.test(t.replace(/Privacy, terms and guidelines/gi, '')), 'the discovery screen opens anonymously with no legal gate, consent prompt or notice', t.slice(0, 200));
    await ctx.close();
  }

  // 6. Reflow at 320 and 390, and 200% text, on a legal page and on Settings
  for (const w of [390, 320]) {
    const { ctx, page } = await newPage(w, 800);
    await page.goto(`${base}/legal/terms`); await h1(page, 'Terms');
    check(!(await overflowX(page)), `${w}: the legal page does not scroll sideways`);
    await scaleText(page, 2); await page.waitForTimeout(400);
    const b = await page.getByRole('button', { name: 'Privacy', exact: true }).boundingBox();
    check(!(await overflowX(page)) && !!b && b.x >= 0 && b.x + b.width <= w + 1, `${w}: at 200% text the legal page still fits and its controls stay reachable`, JSON.stringify(b));
    if (w === 390) await page.screenshot({ path: join(SHOTS, '390-terms-text200.png'), fullPage: true });
    await page.goto(`${base}/settings`); await h1(page, 'Settings');
    check(!(await overflowX(page)), `${w}: Settings with the legal section does not scroll sideways`);
    if (w === 320) await page.screenshot({ path: join(SHOTS, '320-settings-legal.png'), fullPage: true });
    await ctx.close();
  }

  // 7. Nothing left the machine and no legal request went to any backend path
  check(external.length === 0, 'no non-local request was attempted', JSON.stringify(external.slice(0, 3)));
  check(!backendCalls.some((c) => /legal|consent|terms|privacy|guideline/i.test(c)), 'no request mentions legal, consent, terms, privacy or guidelines', JSON.stringify(backendCalls.filter((c) => /legal|consent|terms|privacy|guideline/i.test(c))));
  console.log(`(backend requests seen, all answered 404: ${backendCalls.length})`);
} finally {
  await browser.close(); app.close();
  if (!reuse) rmSync(out, { recursive: true, force: true });
  rmSync(HOME_DIR, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
