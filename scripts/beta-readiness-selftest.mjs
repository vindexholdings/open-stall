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
  const rep = await runReadiness({ origin: ORIGIN, expectedRef: REF, key: KEY, fetchImpl: f.impl });
  const asked = f.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`).sort();
  const allowed = ALLOWED_REQUESTS.map((r) => `${r.method} ${r.path}`);
  check(f.calls.length === 4 && asked.every((a) => allowed.includes(a)), 'exactly four requests, every one on the allowlist', JSON.stringify(asked));
  check(f.calls.every((c) => c.url.startsWith(`${ORIGIN}/`) && c.redirect === 'error' && c.hasSignal), 'every request goes only to the project origin, never follows a redirect, and has a timeout');
  check(f.calls.every((c) => Object.keys(c.headers).every((k) => ['apikey', 'Content-Type'].includes(k)) && c.headers.apikey === KEY && !('Authorization' in c.headers) && !JSON.stringify(c.headers).includes('Bearer')), 'a PUBLISHABLE key is sent only in the apikey header (plus the content header): never as an Authorization Bearer token', JSON.stringify(f.calls.map((c) => Object.keys(c.headers))));
  check(f.calls.filter((c) => c.method === 'GET').every((c) => c.body === undefined), 'GET requests carry no body');
  check(f.calls.filter((c) => c.method === 'POST').every((c) => { const b = JSON.parse(c.body); const spec = REVIEWED_RPCS[new URL(c.url).pathname.split('/').pop()].params; return Object.keys(b).every((k) => k in spec); }), 'POST bodies use only the reviewed argument names');
  check(rep.auth.state === 'OK' && rep.auth.emailConfirmationRequired === true && rep.auth.providers.google === false, 'auth settings are summarised (confirmation required = not autoconfirm)');
  check(rep.data.nearby.returned === 3 && rep.data.nearby.verified === 1 && rep.data.nearby.unverified === 2 && rep.data.nearby.withSourceAttribution === 2 && rep.data.verifiedOnly.returned === 1 && rep.data.nearestVerified.found === true, 'public data is reported as aggregates', JSON.stringify(rep.data));
  const text = formatReport(rep);
  check(!text.includes(KEY) && !text.includes(SENT_NAME) && !text.includes(SENT_ADDR) && !JSON.stringify(rep).includes(SENT_NAME), 'the report contains no key and no row content (names, addresses)');
  check(LIMITATIONS.every((l) => text.includes(l)) && /not total counts/i.test(text) && /UNKNOWN by design/.test(text), 'the report states every limitation and the by-design UNKNOWN list');
  check(/feedback functions[^\n]*deployed/i.test(text) && !f.calls.some((c) => /feedback|reward/i.test(c.url)), 'feedback and rewards availability is reported UNKNOWN and those functions are never invoked');
  const cap = good(); cap.impl = fakeFetch({ 'GET /auth/v1/settings': () => AUTH_OK, 'POST /rest/v1/rpc/nearby_locations': () => ({ status: 200, body: Array.from({ length: 100 }, () => row('unverified')) }), 'POST /rest/v1/rpc/nearest_verified_location': () => ({ status: 200, body: [] }) }).impl;
  const capRep = await runReadiness({ origin: ORIGIN, expectedRef: REF, key: KEY, fetchImpl: cap.impl });
  check(capRep.data.nearby.cappedAt100 === true && /CAPPED at 100/.test(formatReport(capRep)), 'a full page is reported as CAPPED (at least), not as a total');
}

// ---- legacy anon JWT: the documented legacy credential form is kept, with the same allowlist and aggregates
{
  const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const JWT_KEY = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ role: 'anon', iss: 'supabase', ref: REF })}.c2lnbmF0dXJl`;
  const f = good();
  const rep = await runReadiness({ origin: ORIGIN, expectedRef: REF, key: JWT_KEY, fetchImpl: f.impl });
  const asked = f.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`).sort();
  check(f.calls.length === 4 && asked.every((a) => ALLOWED_REQUESTS.map((r) => `${r.method} ${r.path}`).includes(a)), 'legacy anon JWT: the same four allowlisted requests');
  check(f.calls.every((c) => c.headers.apikey === JWT_KEY && c.headers.Authorization === `Bearer ${JWT_KEY}` && Object.keys(c.headers).every((k) => ['apikey', 'Authorization', 'Content-Type'].includes(k))), 'legacy anon JWT: sent in apikey and in the documented legacy Authorization form, nothing else');
  check(rep.data.nearby.returned === 3 && rep.auth.state === 'OK' && !formatReport(rep).includes(JWT_KEY) && !JSON.stringify(rep).includes(JWT_KEY), 'legacy anon JWT: same aggregates, and the key never appears in the report');
  // The header rule follows the validated key type, so a refused key (any user-token or malformed JWT) never gets as far as choosing headers.
  const userTok = `${b64u({ alg: 'HS256' })}.${b64u({ role: 'authenticated', sub: 'u' })}.c2ln`; const fz = good(); let ref = false;
  try { await runReadiness({ origin: ORIGIN, expectedRef: REF, key: userTok, fetchImpl: fz.impl }); } catch (e) { ref = e instanceof Refusal; }
  check(ref && fz.calls.length === 0, 'a signed-in user token is refused before any request (no Authorization form exists for it)');
}

// ---- the wrapper refuses everything else (nothing reaches the fake)
{
  const f = good(); const call = readOnlyFetch({ origin: ORIGIN, expectedRef: REF, key: KEY, fetchImpl: f.impl });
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

// ---- fail-closed key shapes and the exported network boundary (Work's correction request on e9d00f0)
{
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const J = (payload, header = { alg: 'HS256', typ: 'JWT' }, sig = 'c2ln') => `${b64(header)}.${b64(payload)}.${sig}`;
  const BAD_KEYS = [
    ['empty', ''], ['whitespace only', '   '], ['an arbitrary opaque key', 'abcdef0123456789abcdef0123456789'], ['a short opaque key', 'abc'],
    ['an empty publishable suffix', 'sb_publishable_'], ['a too-short publishable suffix', 'sb_publishable_abc'], ['a publishable key with a space', 'sb_publishable_synthetic Synthetic01234567'],
    ['a publishable key with illegal characters', 'sb_publishable_synthetic$$Synthetic01234567'], ['a publishable key with a trailing newline', `${KEY}\n`], ['an unknown sb_ prefix', 'sb_other_syntheticSynthetic01234567'],
    ['a two-part JWT', `${b64({ alg: 'HS256' })}.${b64({ role: 'anon' })}`], ['a four-part JWT', `${J({ role: 'anon' })}.x`], ['a JWT with an empty signature', `${b64({ alg: 'HS256' })}.${b64({ role: 'anon' })}.`],
    ['a JWT with non-base64url parts', 'a$b.c$d.e$f'], ['a JWT whose payload is not JSON', `${b64({ alg: 'HS256' })}.${Buffer.from('not json').toString('base64url')}.c2ln`],
    ['a JWT whose header is not JSON', `${Buffer.from('nope').toString('base64url')}.${b64({ role: 'anon' })}.c2ln`], ['a JWT with no alg', J({ role: 'anon' }, { typ: 'JWT' })],
    ['a JWT payload that is an array', J([1, 2])], ['a JWT payload that is null', `${b64({ alg: 'HS256' })}.${Buffer.from('null').toString('base64url')}.c2ln`],
    ['a JWT with no role', J({ iss: 'synthetic' })], ['a JWT with a non-string role', J({ role: 5 })], ['a JWT with an unknown role', J({ role: 'something_else' })],
    ['a service-role JWT', J({ role: 'service_role' })], ['a supabase_admin JWT', J({ role: 'supabase_admin' })], ['a signed-in user token', J({ role: 'authenticated', sub: 'synthetic-user' })],
    ['an anon JWT that names a subject (user token shape)', J({ role: 'anon', sub: 'synthetic-user' })], ['a secret-form key', `${SECRET_FORM}syntheticSyntheticSynthetic01`],
    ['a mock key', 'qa-mock-anon-key'], ['a very long key', `sb_publishable_${'a'.repeat(5000)}`], ['a key with a NUL character', `sb_publishable_synthetic\u0000Synthetic01234567`],
  ];
  let refusedAll = true; const slipped = [];
  for (const [name, key] of BAD_KEYS) { let ok = false; try { assertPublicKey(key); } catch (e) { ok = e instanceof Refusal; } if (!ok) { refusedAll = false; slipped.push(name); } }
  check(refusedAll, `assertPublicKey refuses all ${BAD_KEYS.length} malformed, opaque, privileged, user-token and mock key shapes (fail closed)`, JSON.stringify(slipped));
  check(assertPublicKey(KEY) === KEY && assertPublicKey(J({ role: 'anon', iss: 'supabase', ref: REF })) !== undefined, 'a structurally valid publishable key and a legacy anon-role JWT are accepted (shape only, not cryptographic verification)');

  // Every refused key, through every exported entry point, with a fake fetch that must never be called.
  let zero = true; const leaked = [];
  for (const [name, key] of BAD_KEYS) {
    for (const entry of ['readOnlyFetch', 'runReadiness']) {
      const f = good(); let refused = false;
      try { if (entry === 'readOnlyFetch') readOnlyFetch({ origin: ORIGIN, expectedRef: REF, key, fetchImpl: f.impl }); else await runReadiness({ origin: ORIGIN, expectedRef: REF, key, fetchImpl: f.impl }); } catch (e) { refused = e instanceof Refusal; }
      if (!refused || f.calls.length !== 0) { zero = false; leaked.push(`${entry}: ${name}`); }
    }
  }
  check(zero, 'a refused key never reaches the network through readOnlyFetch or runReadiness (zero fetch calls for every bad shape)', JSON.stringify(leaked.slice(0, 5)));

  // Direct library calls cannot be sent to another host.
  const BAD_ORIGINS = ['https://evil.example', 'http://' + REF + '.supabase.co', 'https://zzzzzzzzzzzzzzzzzzzz.supabase.co', `https://${REF}.supabase.co.evil.example`, `https://evil-${REF}.supabase.co`, `https://${REF}.supabase.co:8443`, `https://${REF}.supabase.co/rest/v1`, 'https://localhost', '', undefined, `https://user:pw@${REF}.supabase.co`];
  let originsOk = true; const originSlip = [];
  for (const o of BAD_ORIGINS) for (const entry of ['readOnlyFetch', 'runReadiness']) {
    const f = good(); let refused = false;
    try { if (entry === 'readOnlyFetch') readOnlyFetch({ origin: o, expectedRef: REF, key: KEY, fetchImpl: f.impl }); else await runReadiness({ origin: o, expectedRef: REF, key: KEY, fetchImpl: f.impl }); } catch (e) { refused = e instanceof Refusal; }
    if (!refused || f.calls.length !== 0) { originsOk = false; originSlip.push(`${entry}: ${String(o)}`); }
  }
  check(originsOk, `direct library calls with ${BAD_ORIGINS.length} wrong or malformed origins are refused before any request (both entry points)`, JSON.stringify(originSlip.slice(0, 5)));
  let noRef = 0; for (const r of [undefined, '', 'short', 'ABCDEFGHIJKLMNOPQRST', 'abcdefghijklmnopqrs!']) { try { readOnlyFetch({ origin: ORIGIN, expectedRef: r, key: KEY, fetchImpl: good().impl }); } catch (e) { if (e instanceof Refusal) noRef++; } }
  check(noRef === 5, 'a missing or malformed expected project ref is refused at the boundary');

  // The validated origin and key are the only ones used (a later change to the caller's variables cannot redirect requests).
  const caller = { origin: ORIGIN, expectedRef: REF, key: KEY, fetchImpl: undefined }; const fr = good(); caller.fetchImpl = fr.impl;
  const callFn = readOnlyFetch(caller); caller.origin = 'https://evil.example'; caller.key = 'changed';
  await callFn('GET', '/auth/v1/settings');
  check(fr.calls.length === 1 && fr.calls[0].url === `${ORIGIN}/auth/v1/settings` && fr.calls[0].headers.apikey === KEY, 'after construction the origin and key are fixed: changing the caller object cannot redirect or re-key requests');
  check(fr.calls[0].redirect === 'error', 'redirects remain forbidden at the boundary');
  // A fetch that throws never leaks the key into the report text.
  const thr = fakeFetch({ 'GET /auth/v1/settings': () => new Error(`boom ${KEY}`), 'POST /rest/v1/rpc/nearby_locations': () => new Error(`boom ${KEY}`), 'POST /rest/v1/rpc/nearest_verified_location': () => new Error(`boom ${KEY}`) });
  const trep = await runReadiness({ origin: ORIGIN, expectedRef: REF, key: KEY, fetchImpl: thr.impl });
  check(!formatReport(trep).includes(KEY) && !JSON.stringify(trep).includes(KEY), 'a transport error that mentions the key is never echoed into the report');
}

// ---- unavailable or odd answers are UNKNOWN, never "absent"
{
  const cases = [
    ['HTTP 500', () => ({ status: 500, body: { message: 'x' } })], ['HTTP 401', () => ({ status: 401, body: { message: 'x' } })], ['HTTP 404', () => ({ status: 404, body: {} })],
    ['HTTP 429', () => ({ status: 429, body: {} })], ['invalid JSON', () => ({ status: 200, body: 'not json' })], ['a network error', () => new Error('boom')], ['wrong shape (JSON null)', () => ({ status: 200, body: 'null' })],
  ];
  for (const [name, h] of cases) {
    const f = fakeFetch({ 'GET /auth/v1/settings': h, 'POST /rest/v1/rpc/nearby_locations': h, 'POST /rest/v1/rpc/nearest_verified_location': h });
    const rep = await runReadiness({ origin: ORIGIN, expectedRef: REF, key: KEY, fetchImpl: f.impl });
    const states = [rep.auth, ...Object.values(rep.data)].map((x) => x.state);
    const text = formatReport(rep);
    check(states.every((s) => s === 'UNKNOWN') && /UNKNOWN \(/.test(text) && !/\babsent\b|not deployed|does not exist|missing/i.test(text.replace(/Whether the[^\n]*deployed/g, '')), `answer "${name}" is reported UNKNOWN for every check, never as absent`, JSON.stringify(states));
  }
  const f2 = fakeFetch({ 'GET /auth/v1/settings': () => ({ status: 200, body: { external: {} } }), 'POST /rest/v1/rpc/nearby_locations': () => ({ status: 200, body: [] }), 'POST /rest/v1/rpc/nearest_verified_location': () => ({ status: 200, body: [] }) });
  const r2 = await runReadiness({ origin: ORIGIN, expectedRef: REF, key: KEY, fetchImpl: f2.impl });
  const fa = fakeFetch({ 'GET /auth/v1/settings': () => ({ status: 200, body: '[]' }), 'POST /rest/v1/rpc/nearby_locations': () => ({ status: 200, body: [] }), 'POST /rest/v1/rpc/nearest_verified_location': () => ({ status: 200, body: [] }) });
  check((await runReadiness({ origin: ORIGIN, expectedRef: REF, key: KEY, fetchImpl: fa.impl })).auth.state === 'UNKNOWN', 'an array where the settings object is expected is UNKNOWN');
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
  for (const [nm, k] of [['an opaque key', 'abcdef0123456789abcdef0123456789'], ['an empty publishable suffix', 'sb_publishable_'], ['a service-role JWT', `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from('{"role":"service_role"}').toString('base64url')}.c2ln`]]) {
    const r = cli({ ...env, EXPO_PUBLIC_SUPABASE_ANON_KEY: k }, [`--confirm-project=${REAL}`]);
    check(r.code === 2 && /Refused before any request/.test(r.out) && !r.out.includes(k), `CLI: refuses ${nm} without echoing it`, r.out);
  }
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
