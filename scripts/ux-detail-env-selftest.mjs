#!/usr/bin/env node
// Constructed-parent regression for the e2e-ux-detail harness's subprocess environment. Uses ONLY synthetic sentinel values; reads no real environment values.
// Proves env hygiene (allowlist + disposable HOME), not OS-level isolation.
import { readFileSync, existsSync } from 'node:fs';
import { ALLOWED_PARENT_VARS, browserEnv, buildCleanEnv, exportEnv, makeTempHome, mapsExportEnv } from './ux-detail-env.mjs';

let failed = 0;
const check = (ok, name) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) failed++; };

const parent = {
  PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', TZ: 'UTC',
  HOME: '/synthetic/caller/home',
  SYNTHETIC_UNRELATED_SECRET: 'sentinel-secret-1',
  PGSERVICE: 'sentinel-pgservice', PGPASSFILE: '/synthetic/passfile', PGPASSWORD: 'sentinel-pgpassword', PGOPTIONS: '-c sentinel=1', PGHOST: 'sentinel-host',
  AWS_SECRET_ACCESS_KEY: 'sentinel-aws', GOOGLE_APPLICATION_CREDENTIALS: '/synthetic/gcp.json', SUPABASE_ACCESS_TOKEN: 'sentinel-sb', VERCEL_TOKEN: 'sentinel-vercel', GITHUB_TOKEN: 'sentinel-gh',
  NODE_OPTIONS: '--require /synthetic/hook.js', HTTPS_PROXY: 'http://synthetic-proxy',
  EXPO_PUBLIC_SUPABASE_URL: 'https://synthetic-real-project.example', EXPO_PUBLIC_GOOGLE_SIGN_IN: '1', EXPO_PUBLIC_APPLE_SIGN_IN: '1', EXPO_PUBLIC_QA_MOCK: '0',
};
const snapshot = JSON.stringify(parent);
const home = makeTempHome();
const exp = exportEnv(parent, home, 54813, 'mock-anon');
const br = browserEnv(parent, home);

const SENTINEL = /sentinel|synthetic/;
for (const [label, env] of [['export', exp], ['browser', br]]) {
  const leaked = Object.entries(env).filter(([k, v]) => SENTINEL.test(String(v)) && !k.startsWith('EXPO_PUBLIC_') || /^(PG|AWS_|GOOGLE_APPLICATION|SUPABASE_ACCESS|VERCEL_|GITHUB_|NODE_OPTIONS|HTTPS_PROXY|SYNTHETIC)/.test(k));
  check(leaked.length === 0, `${label}: no unrelated secret/service/libpq/provider/proxy/NODE_OPTIONS values survive ${leaked.map(([k]) => k).join(',')}`);
  check(env.HOME === home && env.HOME !== parent.HOME && existsSync(env.HOME), `${label}: HOME is the disposable temp directory, not the caller's HOME`);
  check(env.PATH === parent.PATH && env.LANG === parent.LANG && env.TZ === 'UTC', `${label}: required execution/locale values are kept`);
  check(Object.keys(env).every((k) => ALLOWED_PARENT_VARS.includes(k) || ['HOME', 'TMPDIR'].includes(k) || k.startsWith('EXPO_')), `${label}: only allowlisted or explicit mock names are present`);
}
check(exp.EXPO_PUBLIC_SUPABASE_URL === 'http://127.0.0.1:54813' && exp.EXPO_PUBLIC_SUPABASE_ANON_KEY === 'mock-anon', 'export: supplied mock Supabase config wins over the parent public value');
check(exp.EXPO_PUBLIC_GOOGLE_SIGN_IN === undefined && exp.EXPO_PUBLIC_APPLE_SIGN_IN === undefined && exp.EXPO_PUBLIC_QA_MOCK === undefined, 'export: inherited provider/QA flags are absent (not inherited)');
check(exp.EXPO_NO_DOTENV === '1' && exp.EXPO_NO_TELEMETRY === '1' && exp.EXPO_PUBLIC_MAP_TILE_URL.startsWith('http://127.0.0.1:54813/'), 'export: required mock/build values present');
check(buildCleanEnv(parent, home, { PATH: '/override' }).PATH === '/override', 'explicit overrides win over allowlisted parent values');
check(JSON.stringify(parent) === snapshot, 'the parent environment object is unchanged');

// Call-site guard: the harness must use these helpers where it actually launches children, and must not spawn a PATH-lookup or read the caller's HOME.
const src = readFileSync(new URL('./e2e-ux-detail.mjs', import.meta.url), 'utf8');
check(/execFileSync\('npx'[\s\S]{0,200}env: exportEnv\(process\.env, HOME_DIR/.test(src), 'harness: the Expo export call site passes exportEnv(...)');
check(/chromium\.launch\([\s\S]{0,300}env: browserEnv\(process\.env, HOME_DIR\)/.test(src), 'harness: the chromium.launch call site passes browserEnv(...)');
check(!/\.\.\.process\.env/.test(src) && !/spawnSync/.test(src) && !/process\.env\.HOME/.test(src), 'harness: no inherited-env spread, no discovery spawn, no caller-HOME read');

// ---- OS-BETA-MAP-LAYERS-01: the two web exports of scripts/e2e-maps.mjs (constructed parent only; synthetic sentinels)
{
  const mp = { ...parent, EXPO_PUBLIC_MAP_SATELLITE_URL: 'https://sentinel-imagery.example/{z}/{x}/{y}.jpg', EXPO_PUBLIC_MAP_SATELLITE_ATTRIBUTION: 'sentinel credit', EXPO_PUBLIC_MAP_SATELLITE_MAX_ZOOM: '3', EXPO_PUBLIC_MAP_SATELLITE_PLACEHOLDER: '0', EXPO_PUBLIC_MAP_TILE_URL: 'https://sentinel-tiles.example/{z}/{x}/{y}.png' };
  const snap = JSON.stringify(mp);
  const mh = makeTempHome();
  const complete = mapsExportEnv(mp, mh, 54813, 'mock-anon', 'complete');
  const incomplete = mapsExportEnv(mp, mh, 54813, 'mock-anon', 'incomplete');
  for (const [label, env] of [['maps export (complete)', complete], ['maps export (incomplete)', incomplete]]) {
    check(Object.entries(env).every(([k, v]) => !/sentinel|synthetic/.test(String(v)) || false), `${label}: no parent secret/service/provider/HOME/proxy or parent public map value survives`);
    check(env.HOME === mh && env.HOME !== mp.HOME && env.PATH === mp.PATH && Object.keys(env).every((k) => ALLOWED_PARENT_VARS.includes(k) || ['HOME', 'TMPDIR'].includes(k) || k.startsWith('EXPO_')), `${label}: disposable HOME and only allowlisted or explicit mock names`);
    check(env.EXPO_PUBLIC_MAP_TILE_URL === 'http://127.0.0.1:54813/tiles/{z}/{x}/{y}.png' && env.EXPO_PUBLIC_MAP_SATELLITE_URL === 'http://127.0.0.1:54813/sat/{z}/{x}/{y}.png' && env.EXPO_NO_DOTENV === '1', `${label}: tile and satellite sources are the local mock, set by the harness`);
  }
  check(complete.EXPO_PUBLIC_MAP_SATELLITE_ATTRIBUTION === 'QA mock satellite imagery' && complete.EXPO_PUBLIC_MAP_SATELLITE_MAX_ZOOM === '18' && complete.EXPO_PUBLIC_MAP_SATELLITE_PLACEHOLDER === '1', 'maps export (complete): satellite attribution, zoom and placeholder are the fixed QA values (the parent zoom 3 / placeholder 0 do not leak)');
  check(incomplete.EXPO_PUBLIC_MAP_SATELLITE_ATTRIBUTION === '' && incomplete.EXPO_PUBLIC_MAP_SATELLITE_MAX_ZOOM === undefined && incomplete.EXPO_PUBLIC_MAP_SATELLITE_PLACEHOLDER === undefined, 'maps export (incomplete): URL without attribution, and the parent zoom/placeholder values do not leak in');
  let threw = false; try { mapsExportEnv(mp, mh, 1, 'k', 'other'); } catch { threw = true; }
  check(threw && JSON.stringify(mp) === snap, 'maps export: an unknown variant is refused and the parent object is unchanged');
  const ms = readFileSync(new URL('./e2e-maps.mjs', import.meta.url), 'utf8');
  const calls = [...ms.matchAll(/execFileSync\('npx'[\s\S]*?\}\);/g)].map((x) => x[0]);
  check(calls.length === 2 && calls.every((c) => /env: mapsExportEnv\(process\.env, EXPORT_HOME,/.test(c)) && calls.some((c) => /'complete'/.test(c)) && calls.some((c) => /'incomplete'/.test(c)), 'maps harness: BOTH Expo export call sites pass mapsExportEnv(...) (complete and incomplete)');
  check(!/\.\.\.process\.env/.test(ms), 'maps harness: no inherited-env spread anywhere');
}

// ---- BR-11A: the compact-UI harness launches its children only with the allowlisted environment and a disposable HOME
{
  const cs = readFileSync(new URL('./e2e-compact-ui.mjs', import.meta.url), 'utf8');
  check(/execFileSync\('npx'[\s\S]{0,260}env: buildCleanEnv\(process\.env, HOME_DIR, buildQaEnv\(\{\}/.test(cs), 'compact-ui harness: the Expo export call site passes buildCleanEnv(process.env, HOME_DIR, buildQaEnv({}, ...))');
  check(/chromium\.launch\([\s\S]{0,300}env: browserEnv\(process\.env, HOME_DIR\)/.test(cs), 'compact-ui harness: the chromium.launch call site passes browserEnv(...)');
  check(!/\.\.\.process\.env/.test(cs) && !/spawnSync/.test(cs) && !/process\.env\.HOME/.test(cs), 'compact-ui harness: no inherited-env spread, no discovery spawn, no caller-HOME read');
  check(/createServer/.test(cs) && /127\.0\.0\.1/.test(cs) && !/0\.0\.0\.0/.test(cs), 'compact-ui harness: backend and app servers are loopback-only');
}

// ---- OS-BETA-LEGAL-PREP-01: the legal-pages harness launches its children only with the allowlisted environment and a disposable HOME
{
  const ls = readFileSync(new URL('./e2e-legal.mjs', import.meta.url), 'utf8');
  check(/execFileSync\('npx'[\s\S]{0,260}env: buildCleanEnv\(process\.env, HOME_DIR, buildQaEnv\(\{\}/.test(ls), 'legal harness: the Expo export call site passes buildCleanEnv(process.env, HOME_DIR, buildQaEnv({}, ...))');
  check(/chromium\.launch\([\s\S]{0,200}env: browserEnv\(process\.env, HOME_DIR\)/.test(ls), 'legal harness: the chromium.launch call site passes browserEnv(...)');
  check(!/\.\.\.process\.env/.test(ls) && !/spawnSync/.test(ls) && !/process\.env\.HOME/.test(ls), 'legal harness: no inherited-env spread, no discovery spawn, no caller-HOME read');
  const hostile = { ...parent, EXPO_PUBLIC_FEEDBACK: '1', EXPO_PUBLIC_GOOGLE_SIGN_IN: '1' };
  const { buildQaEnv } = await import('./qa-env.mjs');
  const lh = makeTempHome();
  const env = buildCleanEnv(hostile, lh, buildQaEnv({}, 'http://127.0.0.1:54822'));
  check(!Object.values(env).some((v) => /sentinel|synthetic/.test(String(v))) && env.HOME === lh && env.EXPO_PUBLIC_FEEDBACK === '0', 'legal harness: the constructed environment carries no parent secret or HOME, and the QA launcher values win (feedback forced off)');
}

console.log(failed ? `\n${failed} FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
