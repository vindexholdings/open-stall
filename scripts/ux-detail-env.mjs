// Isolated subprocess environment for the NEW OS-UX-DETAIL-01 e2e harness (scripts/e2e-ux-detail.mjs): the Expo export child, Chromium and nothing else.
// This is an ALLOWLIST: only the variables below are copied from the caller; everything else (cloud/service/libpq/password/provider/token variables, the caller's
// HOME, NODE_OPTIONS, proxies ...) is dropped. HOME is a disposable temporary directory the harness creates. Explicit synthetic mock/public values are applied LAST so they win.
// This is environment hygiene, NOT an OS sandbox: it does not restrict filesystem or network access of the child processes.
import { mkdtempSync } from 'node:fs';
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
