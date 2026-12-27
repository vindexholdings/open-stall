#!/usr/bin/env node
// OS-BETA-FOUNDATION-01 (BR-3): real-browser test that, in a build WITHOUT feedback enabled (the default, the beta setting AND the regular QA launcher environment even when a hostile parent sets EXPO_PUBLIC_FEEDBACK=1), the undeployed
// app-feedback surfaces are absent: Settings shows no feedback entry, each direct route (form, list, detail) shows only a plain notice, and the app
// makes NO request to the feedback functions. The enabled path (flag = 1, mock backend) is covered by the existing e2e-feedback / e2e-nav suites.
// Builds the real Expo web export and serves it; contacts no real service: every non-loopback request is aborted and every request to the (unused) local
// backend URL is answered 404 and recorded. Subprocess environments are an explicit allowlist plus a disposable HOME (see ux-detail-env.mjs); that is
// environment hygiene, not an OS sandbox.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';
import { buildQaEnv } from './qa-env.mjs';
import { approvedChromePath, browserEnv, buildCleanEnv, makeTempHome } from './ux-detail-env.mjs';

const root = new URL('..', import.meta.url).pathname;
const BACKEND_PORT = 54821; // nothing listens here; Playwright answers it
const HOME_DIR = makeTempHome();
const reuse = process.env.E2E_BETAGATE_REUSE_BUILD;
const out = reuse ?? mkdtempSync(join(tmpdir(), 'open-stall-betagate-'));
if (!existsSync(join(out, 'index.html'))) {
  execFileSync('npx', ['expo', 'export', '--clear', '--platform', 'web', '--output-dir', out], {
    cwd: join(root, 'apps/mobile'), stdio: 'inherit',
    // The REAL QA launcher environment (buildQaEnv), built from a hostile constructed parent that sets EXPO_PUBLIC_FEEDBACK=1: the launcher must force it off,
    // so this build proves the regular QA configuration keeps feedback unavailable even when a caller's shell enables the flag. Everything else comes from the
    // allowlisted environment plus a disposable HOME.
    env: buildCleanEnv(process.env, HOME_DIR, buildQaEnv({ EXPO_PUBLIC_FEEDBACK: '1' }, `http://127.0.0.1:${BACKEND_PORT}`)),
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

let failures = 0; let passed = 0;
const check = (ok, name, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`); if (ok) passed++; else failures++; };
const browser = await chromium.launch({ executablePath: approvedChromePath(), args: ['--no-sandbox', '--disable-gpu', '--no-proxy-server'], env: browserEnv(process.env, HOME_DIR) });
const backendCalls = []; const external = [];
const newPage = async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.port === String(BACKEND_PORT)) { backendCalls.push(`${route.request().method()} ${url.pathname}`); return route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"not found"}' }); }
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.protocol === 'data:') return route.continue();
    external.push(url.href); return route.abort();
  });
  return ctx.newPage();
};
const FB_ID = '3f2b9c1e-8f55-4a52-9d3a-0c1a2b3c4d99';
const NOTICE = 'App feedback is not available in this version yet';
const textOf = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');

try {
  // 1. Settings has no feedback entry at all.
  const s = await newPage();
  await s.goto(`${base}/settings`);
  await s.getByRole('heading', { name: 'Settings', level: 1 }).waitFor({ timeout: 30000 });
  const st = await textOf(s);
  check(!/App feedback|Send app feedback|My feedback/i.test(st), 'Settings: no feedback section, no "Send app feedback", no "My feedback"', st.slice(0, 300));
  check((await s.getByRole('button', { name: /feedback/i }).count()) === 0 && (await s.getByRole('link', { name: /feedback/i }).count()) === 0, 'Settings: no control whose name mentions feedback');
  check(/Display|Preferences|Sign in|Distance|Transport/i.test(st), 'Settings: the rest of the screen is intact', st.slice(0, 200));

  // 2. Each direct route shows the notice only.
  for (const [label, path] of [['form', '/feedback'], ['my feedback list', '/feedback/mine'], ['one feedback item', `/feedback/${FB_ID}`]]) {
    const p = await newPage();
    await p.goto(`${base}${path}`);
    await p.getByText(NOTICE, { exact: false }).first().waitFor({ timeout: 30000 });
    const t = await textOf(p);
    check(t.includes(NOTICE) && /Report a problem/.test(t), `direct route ${path} (${label}): shows the plain notice and the restroom-report pointer`);
    const noForm = (await p.getByRole('textbox').count()) === 0 && (await p.getByRole('radio').count()) === 0 && !/Send feedback|Sign in to send|Your feedback/i.test(t.replace(NOTICE, ''));
    check(noForm, `direct route ${path}: no form fields or feedback content are mounted`, t.slice(0, 300));
    check((await p.getByRole('button', { name: 'Back to settings' }).count()) === 1, `direct route ${path}: one Back to settings control`);
    if (path === '/feedback') {
      await p.getByRole('button', { name: 'Back to settings' }).click();
      await p.getByRole('heading', { name: 'Settings', level: 1 }).waitFor({ timeout: 15000 });
      check(new URL(p.url()).pathname.endsWith('/settings'), 'Back to settings returns to Settings');
    }
  }

  // 3. No request reached any feedback function, and nothing left the machine.
  const fb = backendCalls.filter((c) => /feedback/i.test(c));
  check(fb.length === 0, 'no request to any feedback function from Settings or any direct route', JSON.stringify(fb));
  check(external.length === 0, 'no non-local request was attempted', JSON.stringify(external.slice(0, 3)));
  console.log(`(backend requests seen, all answered 404: ${backendCalls.length})`);
} finally {
  await browser.close(); app.close();
}
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
