#!/usr/bin/env node
// OS-BETA-FOUNDATION-01 (BR-2, restricted): tests of the read-only readiness diagnostic with SYNTHETIC fakes only. No real host is contacted; the fake fetch records
// every request so the tests can prove exactly what the diagnostic asks for. Subprocess tests use an explicit allowlist environment and a disposable HOME
// (ux-detail-env.mjs): environment hygiene, not an OS sandbox.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { ALLOWED_REQUESTS, assertProjectOrigin, assertPublicKey, formatReport, LIMITATIONS, readOnlyFetch, Refusal, REVIEWED_RPCS, runReadiness } from './beta-readiness.mjs';
import { buildCleanEnv, makeTempHome } from './ux-detail-env.mjs';

// Secret-shaped test values are assembled at runtime so this file never contains a literal that the repository secret scanner (rightly) flags.
const SECRET_FORM = `${['sb', 'secret'].join('_')}_`;

let passed = 0; let failures = 0;
const check = (ok, name, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`); if (ok) passed++; else failures++; };

const REF = 'abcdefghijklmnopqrst';
const ORIGIN = `https://${REF}.supabase.co`;
const KEY = 'sb_publishable_syntheticSyntheticSynthetic0123';
const SENT_NAME = 'SENTINEL-RESTROOM-NAME'; const SENT_ADDR = 'SENTINEL-ADDRESS-1';

function fakeFetch(handlers = {}) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body, redirect: init.redirect, hasSignal: !!init.signal });
    const u = new URL(url);
    const h = handlers[`${init.method} ${u.pathname}`];
    const out = h ? await h(init) : { status: 200, body: [] };
    if (out instanceof Error) throw out;
    return { status: out.status, text: async () => (typeof out.body === 'string' ? out.body : JSON.stringify(out.body)) };
  };
  return { impl, calls };
}
const row = (verification, attribution) => ({ id: 'x', name: SENT_NAME, address_line: SENT_ADDR, verification, attribution: attribution ?? null });
const AUTH_OK = { status: 200, body: { disable_signup: false, mailer_autoconfirm: false, external: { email: true, google: false, apple: false } } };
const good = () => fakeFetch({
  'GET /auth/v1/settings': () => AUTH_OK,
  'POST /rest/v1/rpc/nearby_locations': (init) => ({ status: 200, body: JSON.parse(init.body).p_verified_only ? [row('verified', 'x')] : [row('verified', 'x'), row('unverified', 'OpenStreetMap contributors'), row('unverified')] }),
  'POST /rest/v1/rpc/nearest_verified_location': () => ({ status: 200, body: [row('verified')] }),
});

// ---- exactly what is requested
{
  const f = good();
  const rep = await runReadiness({ origin: ORIGIN, key: KEY, fetchImpl: f.impl });
  const asked = f.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`).sort();
  const allowed = ALLOWED_REQUESTS.map((r) => `${r.method} ${r.path}`);
  check(f.calls.length === 4 && asked.every((a) => allowed.includes(a)), 'exactly four requests, every one on the allowlist', JSON.stringify(asked));
  check(f.calls.every((c) => c.url.startsWith(`${ORIGIN}/`) && c.redirect === 'error' && c.hasSignal), 'every request goes only to the project origin, never follows a redirect, and has a timeout');
  check(f.calls.every((c) => Object.keys(c.headers).every((k) => ['apikey', 'Authorization', 'Content-Type'].includes(k)) && c.headers.apikey === KEY && c.headers.Authorization === `Bearer ${KEY}`), 'only the public key is sent, in the standard headers, nothing else');
  check(f.calls.filter((c) => c.method === 'GET').every((c) => c.body === undefined), 'GET requests carry no body');
  check(f.calls.filter((c) => c.method === 'POST').every((c) => { const b = JSON.parse(c.body); const spec = REVIEWED_RPCS[new URL(c.url).pathname.split('/').pop()].params; return Object.keys(b).every((k) => k in spec); }), 'POST bodies use only the reviewed argument names');
  check(rep.auth.state === 'OK' && rep.auth.emailConfirmationRequired === true && rep.auth.providers.google === false, 'auth settings are summarised (confirmation required = not autoconfirm)');
  check(rep.data.nearby.returned === 3 && rep.data.nearby.verified === 1 && rep.data.nearby.unverified === 2 && rep.data.nearby.withSourceAttribution === 2 && rep.data.verifiedOnly.returned === 1 && rep.data.nearestVerified.found === true, 'public data is reported as aggregates', JSON.stringify(rep.data));
  const text = formatReport(rep);
  check(!text.includes(KEY) && !text.includes(SENT_NAME) && !text.includes(SENT_ADDR) && !JSON.stringify(rep).includes(SENT_NAME), 'the report contains no key and no row content (names, addresses)');
  check(LIMITATIONS.every((l) => text.includes(l)) && /not total counts/i.test(text) && /UNKNOWN by design/.test(text), 'the report states every limitation and the by-design UNKNOWN list');
  check(/feedback functions[^\n]*deployed/i.test(text) && !f.calls.some((c) => /feedback|reward/i.test(c.url)), 'feedback and rewards availability is reported UNKNOWN and those functions are never invoked');
  const cap = good(); cap.impl = fakeFetch({ 'GET /auth/v1/settings': () => AUTH_OK, 'POST /rest/v1/rpc/nearby_locations': () => ({ status: 200, body: Array.from({ length: 100 }, () => row('unverified')) }), 'POST /rest/v1/rpc/nearest_verified_location': () => ({ status: 200, body: [] }) }).impl;
  const capRep = await runReadiness({ origin: ORIGIN, key: KEY, fetchImpl: cap.impl });
  check(capRep.data.nearby.cappedAt100 === true && /CAPPED at 100/.test(formatReport(capRep)), 'a full page is reported as CAPPED (at least), not as a total');
}

// ---- the wrapper refuses everything else (nothing reaches the fake)
{
  const f = good(); const call = readOnlyFetch({ origin: ORIGIN, key: KEY, fetchImpl: f.impl });
  const bad = [
    ['POST', '/rest/v1/rpc/submit_feedback', {}], ['POST', '/rest/v1/rpc/list_my_feedback', {}], ['POST', '/rest/v1/rpc/get_my_progress', {}], ['POST', '/rest/v1/rpc/check_in', {}],
    ['POST', '/rest/v1/rpc/get_public_location', { p_id: 'x' }], ['GET', '/rest/v1/locations', undefined], ['GET', '/rest/v1/', undefined],
    ['POST', '/auth/v1/signup', {}], ['POST', '/auth/v1/token', {}], ['POST', '/auth/v1/recover', {}], ['GET', '/auth/v1/settings?x=1', undefined],
    ['PATCH', '/rest/v1/rpc/nearby_locations', {}], ['DELETE', '/auth/v1/settings', undefined], ['GET', '/rest/v1/rpc/nearby_locations', undefined],
    ['POST', '/rest/v1/rpc/nearby_locations', { p_lat: 1, p_lng: 2, p_evil: 3 }], ['POST', '/rest/v1/rpc/nearby_locations', { p_lat: '1' }],
    ['POST', '/rest/v1/rpc/nearby_locations', { p_lat: Number.NaN }], ['POST', '/rest/v1/rpc/nearby_locations', [1]], ['GET', '/auth/v1/settings', { x: 1 }],
    ['POST', 'https://evil.example/rest/v1/rpc/nearby_locations', {}], ['POST', '//evil.example/x', {}],
  ];
  let allRefused = true; const slipped = [];
  for (const [m, p, b] of bad) { try { await call(m, p, b); allRefused = false; slipped.push(`${m} ${p}`); } catch (e) { if (!(e instanceof Refusal)) { allRefused = false; slipped.push(`${m} ${p} (non-refusal)`); } } }
  check(allRefused && f.calls.length === 0, `the wrapper refuses ${bad.length} non-allowlisted or malformed requests and none reaches the network`, JSON.stringify(slipped));
}

// ---- origin and key guards run before any request
for (const [name, url] of [
  ['http (not https)', `http://${REF}.supabase.co`], ['a different supabase project', 'https://zzzzzzzzzzzzzzzzzzzz.supabase.co'], ['an arbitrary host', 'https://api.synthetic.example'],
  ['localhost', 'https://localhost'], ['a port', `https://${REF}.supabase.co:8443`], ['a path', `https://${REF}.supabase.co/rest/v1`], ['a query', `https://${REF}.supabase.co/?a=1`],
  ['credentials', `https://user:pw@${REF}.supabase.co`], ['a look-alike host', `https://${REF}.supabase.co.evil.example`], ['a look-alike prefix', `https://evil-${REF}.supabase.co`], ['empty', ''], ['not a URL', 'nope'],
]) {
  let refused = false; try { assertProjectOrigin(url, REF); } catch (e) { refused = e instanceof Refusal; }
  check(refused, `origin refused: ${name}`);
}
check(assertProjectOrigin(ORIGIN, REF) === ORIGIN && assertProjectOrigin(`${ORIGIN}/`, REF) === ORIGIN, 'the exact project origin is accepted');
for (const [name, key] of [['empty', ''], ['a mock key', 'qa-mock-anon-key'], ['the e2e mock key', 'mock-anon-key-not-real'], ['a secret-form key', `${SECRET_FORM}syntheticSyntheticSynthetic01`], ['a service-role JWT', `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from('{"role":"service_role"}').toString('base64url')}.s`]]) {
  let refused = false; try { assertPublicKey(key); } catch (e) { refused = e instanceof Refusal; }
  check(refused, `key refused: ${name}`);
}
check(assertPublicKey(KEY) === KEY, 'a publishable key is accepted');

// ---- unavailable or odd answers are UNKNOWN, never "absent"
{
  const cases = [
    ['HTTP 500', () => ({ status: 500, body: { message: 'x' } })], ['HTTP 401', () => ({ status: 401, body: { message: 'x' } })], ['HTTP 404', () => ({ status: 404, body: {} })],
    ['HTTP 429', () => ({ status: 429, body: {} })], ['invalid JSON', () => ({ status: 200, body: 'not json' })], ['a network error', () => new Error('boom')], ['wrong shape (JSON null)', () => ({ status: 200, body: 'null' })],
  ];
  for (const [name, h] of cases) {
    const f = fakeFetch({ 'GET /auth/v1/settings': h, 'POST /rest/v1/rpc/nearby_locations': h, 'POST /rest/v1/rpc/nearest_verified_location': h });
    const rep = await runReadiness({ origin: ORIGIN, key: KEY, fetchImpl: f.impl });
    const states = [rep.auth, ...Object.values(rep.data)].map((x) => x.state);
    const text = formatReport(rep);
    check(states.every((s) => s === 'UNKNOWN') && /UNKNOWN \(/.test(text) && !/\babsent\b|not deployed|does not exist|missing/i.test(text.replace(/Whether the[^\n]*deployed/g, '')), `answer "${name}" is reported UNKNOWN for every check, never as absent`, JSON.stringify(states));
  }
  const f2 = fakeFetch({ 'GET /auth/v1/settings': () => ({ status: 200, body: { external: {} } }), 'POST /rest/v1/rpc/nearby_locations': () => ({ status: 200, body: [] }), 'POST /rest/v1/rpc/nearest_verified_location': () => ({ status: 200, body: [] }) });
  const r2 = await runReadiness({ origin: ORIGIN, key: KEY, fetchImpl: f2.impl });
  const fa = fakeFetch({ 'GET /auth/v1/settings': () => ({ status: 200, body: '[]' }), 'POST /rest/v1/rpc/nearby_locations': () => ({ status: 200, body: [] }), 'POST /rest/v1/rpc/nearest_verified_location': () => ({ status: 200, body: [] }) });
  check((await runReadiness({ origin: ORIGIN, key: KEY, fetchImpl: fa.impl })).auth.state === 'UNKNOWN', 'an array where the settings object is expected is UNKNOWN');
  check(r2.auth.signupDisabled === 'UNKNOWN' && r2.auth.emailConfirmationRequired === 'UNKNOWN' && r2.auth.providers.google === 'UNKNOWN', 'settings fields that are missing are UNKNOWN (not false)');
  check(r2.data.nearby.returned === 0 && r2.data.nearestVerified.found === false, 'an empty answer is reported as zero public rows, which is a real answer, distinct from UNKNOWN');
}

// ---- the reviewed RPC definitions are still what was reviewed (forces a re-review if a migration changes them)
{
  const dir = new URL('../supabase/migrations/', import.meta.url).pathname;
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql'));
  for (const fn of Object.keys(REVIEWED_RPCS)) {
    const defs = files.filter((f) => new RegExp(`create (or replace )?function public\\.${fn}\\b`, 'i').test(readFileSync(dir + f, 'utf8')));
    check(defs.length === 1 && defs[0] === REVIEWED_RPCS[fn].migration, `${fn}: defined in exactly one migration, the one that was reviewed`, JSON.stringify(defs));
    const sql = readFileSync(dir + REVIEWED_RPCS[fn].migration, 'utf8');
    const start = sql.search(new RegExp(`create (or replace )?function public\\.${fn}\\b`, 'i'));
    const end = sql.indexOf('$$;', sql.indexOf('as $$', start) + 5);
    const def = sql.slice(start, end + 3);
    const body = def.slice(def.indexOf('as $$') + 5, def.lastIndexOf('$$;'));
    check(/\bstable\b/i.test(def.slice(0, def.indexOf('as $$'))) && /security definer/i.test(def) && /set search_path = ''/i.test(def), `${fn}: declared STABLE (cannot write) SECURITY DEFINER with an empty search_path`);
    check(!/\b(insert|update|delete|truncate|alter|drop|create|grant|revoke|perform|set_config|nextval|setval|pg_advisory\w*|copy|execute|call|do)\b/i.test(body.replace(/--[^\n]*/g, '')), `${fn}: body contains no write, DDL, lock, sequence or dynamic-SQL verb`);
  }
}

// ---- the CLI refuses before any request (constructed environment, synthetic values)
{
  const HOME = makeTempHome();
  const cli = (over, args) => { const r = spawnSync(process.execPath, [new URL('./verify-beta-readiness.mjs', import.meta.url).pathname, ...args], { env: buildCleanEnv({ PATH: process.env.PATH }, HOME, over), encoding: 'utf8', cwd: HOME, timeout: 20000 }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  const REAL = 'xzzbcejgprilmolvdaes'; // the ref recorded in ENVIRONMENT.md
  const env = { EXPO_PUBLIC_SUPABASE_URL: `https://${REAL}.supabase.co`, EXPO_PUBLIC_SUPABASE_ANON_KEY: KEY };
  const a = cli(env, []);
  check(a.code === 2 && /confirm-project/.test(a.out), 'CLI: refuses without --confirm-project', a.out);
  const b = cli(env, [`--confirm-project=${REF}`]);
  check(b.code === 2 && /confirm-project/.test(b.out), 'CLI: refuses a --confirm-project that is not the project in ENVIRONMENT.md', b.out);
  const c = cli({ ...env, EXPO_PUBLIC_SUPABASE_URL: `https://${REF}.supabase.co` }, [`--confirm-project=${REAL}`]);
  check(c.code === 2 && /not the project recorded/.test(c.out), 'CLI: refuses a URL for a different project even with a confirmation', c.out);
  const d = cli({ ...env, EXPO_PUBLIC_SUPABASE_ANON_KEY: `${SECRET_FORM}syntheticSyntheticSynthetic01` }, [`--confirm-project=${REAL}`]);
  check(d.code === 2 && /KEY-PRIVILEGED/.test(d.out) && !d.out.includes(SECRET_FORM), 'CLI: refuses a secret-form key without echoing it', d.out);
  const e = cli(env, [`--confirm-project=${REAL}`, '--url=https://evil.example']);
  check(e.code === 2 && /unknown argument/.test(e.out), 'CLI: has no way to point at another URL (unknown argument refused)', e.out);
  const g = cli(env, [`--confirm-project=${REAL}`, '--radius=999999']);
  check(g.code === 2 && /--radius/.test(g.out), 'CLI: refuses an out-of-range numeric option', g.out);
}

// ---- source guards
{
  const strip = (s) => s.replace(/^\s*\/\/.*$/gm, '');
  const lib = strip(readFileSync(new URL('./beta-readiness.mjs', import.meta.url), 'utf8'));
  const cliSrc = strip(readFileSync(new URL('./verify-beta-readiness.mjs', import.meta.url), 'utf8'));
  check(!/node:(fs|http|https|net|child_process|dns)|process\.env|\bXMLHttpRequest\b|WebSocket/.test(lib) && (lib.match(/fetchImpl\(/g) ?? []).length === 1 && (lib.match(/globalThis\.fetch/g) ?? []).length === 1, 'library: one network call site (the wrapper), no filesystem, process or environment access');
  check(!/\bfetch\(/.test(cliSrc) && !/child_process/.test(cliSrc) && /readFileSync\(new URL\('\.\.\/ENVIRONMENT\.md'/.test(cliSrc) && !/service.?role/i.test(cliSrc), 'CLI: no direct network call, no process spawning, reads only ENVIRONMENT.md, no service-role handling');
  check(/process\.env\.EXPO_PUBLIC_SUPABASE_URL/.test(cliSrc) && /process\.env\.EXPO_PUBLIC_SUPABASE_ANON_KEY/.test(cliSrc) && (cliSrc.match(/process\.env/g) ?? []).length === 2, 'CLI: reads exactly two environment variables (the public URL and public key)');
}

console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
