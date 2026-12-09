// Isolated subprocess environment for the NEW OS-UX-DETAIL-01 e2e harness (scripts/e2e-ux-detail.mjs): the Expo export child, Chromium and nothing else.
// This is an ALLOWLIST: only the variables below are copied from the caller; everything else (cloud/service/libpq/password/provider/token variables, the caller's
// HOME, NODE_OPTIONS, proxies ...) is dropped. HOME is a disposable temporary directory the harness creates. Explicit synthetic mock/public values are applied LAST so they win.
// This is environment hygiene, NOT an OS sandbox: it does not restrict filesystem or network access of the child processes.
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Needed only to locate executables, render text and format dates. No credential-bearing names belong here.
export const ALLOWED_PARENT_VARS = ['PATH', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', 'CI'];

export function makeTempHome() {
  return mkdtempSync(join(tmpdir(), 'open-stall-uxdetail-home-'));
}

export function buildCleanEnv(parentEnv, home, overrides = {}) {
  const env = {};
  for (const k of ALLOWED_PARENT_VARS) if (typeof parentEnv[k] === 'string') env[k] = parentEnv[k];
  env.HOME = home;
  env.TMPDIR = home;
  return { ...env, ...overrides };
}

// Expo export: synthetic mock + public build configuration only.
export function exportEnv(parentEnv, home, mockPort, anonKey) {
  return buildCleanEnv(parentEnv, home, {
    EXPO_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${mockPort}`,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: anonKey,
    EXPO_PUBLIC_MAP_TILE_URL: `http://127.0.0.1:${mockPort}/tiles/{z}/{x}/{y}.png`,
    EXPO_PUBLIC_MAP_ATTRIBUTION: 'QA mock tiles',
    EXPO_PUBLIC_MAP_TILE_PLACEHOLDER: '1',
    EXPO_NO_TELEMETRY: '1',
    EXPO_NO_DOTENV: '1',
  });
}

// Chromium: no mock config needed.
export function browserEnv(parentEnv, home) {
  return buildCleanEnv(parentEnv, home);
}

// Approved fixed executable locations or an explicitly supplied CHROME_BIN only (no PATH lookup subprocess, nothing under the caller's HOME).
// Shared by the new beta e2e suites so each does not carry its own copy.
export function approvedChromePath(parentEnv = process.env) {
  if (parentEnv.CHROME_BIN && existsSync(parentEnv.CHROME_BIN)) return parentEnv.CHROME_BIN;
  const base = '/opt/pw-browsers';
  if (existsSync(base)) for (const d of readdirSync(base).sort().reverse()) for (const rel of ['chrome-linux/headless_shell', 'chrome-linux/chrome']) if (existsSync(join(base, d, rel))) return join(base, d, rel);
  for (const p of ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']) if (existsSync(p)) return p;
  throw new Error('No Chrome/Chromium found at an approved location (set CHROME_BIN to an approved path).');
}
