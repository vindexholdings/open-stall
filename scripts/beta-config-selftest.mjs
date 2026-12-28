#!/usr/bin/env node
// OS-BETA-FOUNDATION-01 (BR-1): positive and negative tests of the beta configuration guard. SYNTHETIC values only (no real project, key or tile account).
// Test subprocesses use an explicit allowlist environment and a disposable HOME (ux-detail-env.mjs); that is environment hygiene, not an OS sandbox.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { publicKeyKind, validateBetaConfig } from './beta-config.mjs';
import { buildQaEnv } from './qa-env.mjs';
import { buildCleanEnv, makeTempHome } from './ux-detail-env.mjs';

// Secret-shaped test values are assembled at runtime so this file never contains a literal that the repository secret scanner (rightly) flags.
const SECRET_FORM = `${['sb', 'secret'].join('_')}_`;
const SR_VAR = ['EXPO', 'PUBLIC', 'SERVICE', 'ROLE', 'KEY'].join('_');

let passed = 0; let failures = 0;
const check = (ok, name, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  ${detail}`}`); if (ok) passed++; else failures++; };

const REF = 'abcdefghijklmnopqrst'; // synthetic project ref
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (role) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role, iss: 'synthetic' })}.sig`;
const GOOD = {
  EXPO_PUBLIC_SUPABASE_URL: `https://${REF}.supabase.co`,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_syntheticSyntheticSynthetic0123',
  EXPO_PUBLIC_MAP_TILE_URL: 'https://tiles.synthetic.example/street/{z}/{x}/{y}.png',
  EXPO_PUBLIC_MAP_ATTRIBUTION: '© Synthetic Maps and contributors',
};
const OPTS = { expectedProjectRef: REF };
const run = (env, opts = OPTS) => validateBetaConfig(env, opts);
const rules = (r, level) => r.findings.filter((f) => !level || f.level === level).map((f) => f.rule).sort();
const withOver = (over) => { const e = { ...GOOD }; for (const [k, v] of Object.entries(over)) { if (v === undefined) delete e[k]; else e[k] = v; } return e; };

// ---- positive
const good = run(GOOD);
check(good.ok && good.findings.length === 0, 'a well-formed hosted configuration passes with no findings', JSON.stringify(good.findings));
check(run({ ...GOOD, EXPO_PUBLIC_SUPABASE_ANON_KEY: jwt('anon') }).ok, 'a JWT public key with role anon is accepted');
check(run(withOver({ EXPO_PUBLIC_SUPABASE_URL: 'https://custom.synthetic.example' }), { allowedSupabaseHosts: ['custom.synthetic.example'] }).ok, 'an explicitly allowed custom backend host is accepted (no project-ref match is asserted without a ref)');
check(rules(run({ ...GOOD, EXPO_PUBLIC_MAP_TILE_URL: 'https://tiles.synthetic.example/s/{z}/{x}/{y}.png?key=synthetic' }), 'warn').join() === 'TILE-QUERY' && run({ ...GOOD, EXPO_PUBLIC_MAP_TILE_URL: 'https://tiles.synthetic.example/s/{z}/{x}/{y}.png?key=synthetic' }).ok, 'a tile URL with a query string is a WARNING, not an error');

// ---- negative: each bad input is rejected with its own rule (errors only the expected rule unless stated)
const SAT_OK = { EXPO_PUBLIC_MAP_SATELLITE_URL: 'https://imagery.synthetic.example/{z}/{x}/{y}.jpg', EXPO_PUBLIC_MAP_SATELLITE_ATTRIBUTION: 'Imagery © <a href="https://imagery.synthetic.example/terms">Synthetic Imagery</a>' };
const NEG = [
  ['backend URL missing', withOver({ EXPO_PUBLIC_SUPABASE_URL: undefined }), ['URL-MISSING']],
  ['backend URL not https', withOver({ EXPO_PUBLIC_SUPABASE_URL: `http://${REF}.supabase.co` }), ['URL-NOT-HTTPS']],
  ['backend URL is localhost', withOver({ EXPO_PUBLIC_SUPABASE_URL: 'https://localhost:54321' }), ['URL-LOCAL']],
  ['backend URL is loopback ip', withOver({ EXPO_PUBLIC_SUPABASE_URL: 'https://127.0.0.1:54800' }), ['URL-LOCAL']],
  ['backend URL is a private LAN ip', withOver({ EXPO_PUBLIC_SUPABASE_URL: 'https://192.168.1.20:54800' }), ['URL-LOCAL']],
  ['backend URL is the QA mock on http loopback', withOver({ EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54800' }), ['URL-LOCAL', 'URL-NOT-HTTPS']],
  ['backend URL is a .local host', withOver({ EXPO_PUBLIC_SUPABASE_URL: 'https://qa-box.local' }), ['URL-LOCAL']],
  ['backend URL has credentials', withOver({ EXPO_PUBLIC_SUPABASE_URL: `https://user:pw@${REF}.supabase.co` }), ['URL-EXTRAS']],
  ['backend URL has a query', withOver({ EXPO_PUBLIC_SUPABASE_URL: `https://${REF}.supabase.co/?a=1` }), ['URL-EXTRAS']],
  ['backend host not supabase.co and not allowed', withOver({ EXPO_PUBLIC_SUPABASE_URL: 'https://api.synthetic.example' }), ['URL-NOT-SUPABASE', 'URL-WRONG-PROJECT']],
  ['backend is a different supabase project', withOver({ EXPO_PUBLIC_SUPABASE_URL: 'https://zzzzzzzzzzzzzzzzzzzz.supabase.co' }), ['URL-WRONG-PROJECT']],
  ['backend URL not a URL', withOver({ EXPO_PUBLIC_SUPABASE_URL: 'not a url' }), ['URL-INVALID']],
  ['public key missing', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: undefined }), ['KEY-MISSING']],
  ['public key is the e2e mock key', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: 'mock-anon-key-not-real' }), ['KEY-MOCK']],
  ['public key is the QA mock key', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: 'qa-mock-anon-key' }), ['KEY-MOCK']],
  ['public key is a secret-form key', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: `${SECRET_FORM}syntheticSyntheticSynthetic01` }), ['KEY-PRIVILEGED']],
  ['public key is an arbitrary opaque key', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: 'abcdef0123456789abcdef0123456789' }), ['KEY-MALFORMED']],
  ['public key is a publishable prefix with an empty suffix', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_' }), ['KEY-MALFORMED']],
  ['public key is a publishable key with a short suffix', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_abc' }), ['KEY-MALFORMED']],
  ['public key is an unknown sb_ prefix', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_other_syntheticSynthetic01234567' }), ['KEY-MALFORMED']],
  ['public key is a malformed JWT (payload not JSON)', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: `${b64({ alg: 'HS256' })}.${Buffer.from('not json').toString('base64url')}.c2ln` }), ['KEY-MALFORMED']],
  ['public key is a JWT with an empty signature', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: `${b64({ alg: 'HS256' })}.${b64({ role: 'anon' })}.` }), ['KEY-MALFORMED']],
  ['public key is a JWT with no role', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: `${b64({ alg: 'HS256' })}.${b64({ iss: 'x' })}.c2ln` }), ['KEY-MALFORMED']],
  ['public key is a JWT with an unknown role', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: `${b64({ alg: 'HS256' })}.${b64({ role: 'other' })}.c2ln` }), ['KEY-MALFORMED']],
  ['public key is a signed-in user token', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: `${b64({ alg: 'HS256' })}.${b64({ role: 'authenticated', sub: 'u' })}.c2ln` }), ['KEY-USER-TOKEN']],
  ['public key is an anon JWT that names a subject', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: `${b64({ alg: 'HS256' })}.${b64({ role: 'anon', sub: 'u' })}.c2ln` }), ['KEY-USER-TOKEN']],
  ['public key has a trailing newline', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_syntheticSyntheticSynthetic0123\n' }), ['KEY-MALFORMED']],
  ['public key is a service-role JWT', withOver({ EXPO_PUBLIC_SUPABASE_ANON_KEY: jwt('service_role') }), ['KEY-PRIVILEGED']],
  ['a secret-named public variable', withOver({ [SR_VAR]: 'x' }), ['PUBLIC-SECRETISH']],
  ['a token-named public variable', withOver({ EXPO_PUBLIC_API_TOKEN: 'x' }), ['PUBLIC-SECRETISH']],
  ['QA mock switch on', withOver({ EXPO_PUBLIC_QA_MOCK: '1' }), ['QA-MOCK']],
  ['placeholder tiles switch on', withOver({ EXPO_PUBLIC_MAP_TILE_PLACEHOLDER: '1' }), ['QA-PLACEHOLDER-TILES']],
  ['local Leaflet base set', withOver({ EXPO_PUBLIC_LEAFLET_BASE_URL: 'http://127.0.0.1:54800/leaflet' }), ['QA-LEAFLET-BASE']],
  ['tile URL missing (development default)', withOver({ EXPO_PUBLIC_MAP_TILE_URL: undefined }), ['TILE-DEFAULT-DEV']],
  ['tile URL is the OSM development server', withOver({ EXPO_PUBLIC_MAP_TILE_URL: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' }), ['TILE-OSM-DEV']],
  ['tile URL is an OSM subdomain', withOver({ EXPO_PUBLIC_MAP_TILE_URL: 'https://a.tile.openstreetmap.org/{z}/{x}/{y}.png' }), ['TILE-OSM-DEV']],
  ['tile URL is the mock tile server', withOver({ EXPO_PUBLIC_MAP_TILE_URL: 'http://127.0.0.1:54800/tiles/{z}/{x}/{y}.png' }), ['TILE-LOCAL', 'TILE-NOT-HTTPS']],
  ['tile URL not https', withOver({ EXPO_PUBLIC_MAP_TILE_URL: 'http://tiles.synthetic.example/{z}/{x}/{y}.png' }), ['TILE-NOT-HTTPS']],
  ['tile URL lacks placeholders', withOver({ EXPO_PUBLIC_MAP_TILE_URL: 'https://tiles.synthetic.example/street.png' }), ['TILE-TEMPLATE']],
  ['tile URL has credentials', withOver({ EXPO_PUBLIC_MAP_TILE_URL: 'https://u:p@tiles.synthetic.example/{z}/{x}/{y}.png' }), ['TILE-CREDENTIALS']],
  ['attribution missing', withOver({ EXPO_PUBLIC_MAP_ATTRIBUTION: undefined }), ['ATTR-MISSING']],
  ['attribution blank', withOver({ EXPO_PUBLIC_MAP_ATTRIBUTION: '   ' }), ['ATTR-MISSING']],
  ['attribution is the QA mock text', withOver({ EXPO_PUBLIC_MAP_ATTRIBUTION: 'QA mock tiles' }), ['ATTR-MOCK']],
  ['rewards progress live', withOver({ EXPO_PUBLIC_REWARDS_PROGRESS: 'live' }), ['REWARDS-ON']],
  ...['http://localhost', 'https://demo.example.org', 'https://127.0.0.1'].map(url => ['unapproved routing '+url, withOver({ EXPO_PUBLIC_VALHALLA_URL: url }), ['ROUTING-UNAPPROVED']]),
  ['feedback on without approval', withOver({ EXPO_PUBLIC_FEEDBACK: '1' }), ['FEEDBACK-ON']],
  ['satellite placeholder switch on', withOver({ EXPO_PUBLIC_MAP_SATELLITE_PLACEHOLDER: '1' }), ['QA-PLACEHOLDER-SATELLITE']],
  ['satellite URL without its own attribution', withOver({ EXPO_PUBLIC_MAP_SATELLITE_URL: SAT_OK['EXPO_PUBLIC_MAP_SATELLITE_URL'] }), ['SAT-ATTR-MISSING']],
  ['satellite attribution is only markup', withOver({ ...SAT_OK, EXPO_PUBLIC_MAP_SATELLITE_ATTRIBUTION: '<a href="https://x.example"></a>' }), ['SAT-ATTR-MISSING']],
  ['satellite attribution is the QA mock text', withOver({ ...SAT_OK, EXPO_PUBLIC_MAP_SATELLITE_ATTRIBUTION: 'QA mock satellite imagery' }), ['SAT-ATTR-MOCK']],
  ['satellite URL not https', withOver({ ...SAT_OK, EXPO_PUBLIC_MAP_SATELLITE_URL: 'http://imagery.synthetic.example/{z}/{x}/{y}.jpg' }), ['SAT-NOT-HTTPS']],
  ['satellite URL lacks placeholders', withOver({ ...SAT_OK, EXPO_PUBLIC_MAP_SATELLITE_URL: 'https://imagery.synthetic.example/sat.jpg' }), ['SAT-TEMPLATE']],
  ['satellite URL has credentials', withOver({ ...SAT_OK, EXPO_PUBLIC_MAP_SATELLITE_URL: 'https://u:p@imagery.synthetic.example/{z}/{x}/{y}.jpg' }), ['SAT-CREDENTIALS']],
  ['satellite URL is the mock server', withOver({ ...SAT_OK, EXPO_PUBLIC_MAP_SATELLITE_URL: 'http://127.0.0.1:54800/sat/{z}/{x}/{y}.png' }), ['SAT-LOCAL', 'SAT-NOT-HTTPS']],
  ['satellite URL is the OSM street server', withOver({ ...SAT_OK, EXPO_PUBLIC_MAP_SATELLITE_URL: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' }), ['SAT-IS-STREET']],
  ['satellite URL is not a URL', withOver({ ...SAT_OK, EXPO_PUBLIC_MAP_SATELLITE_URL: 'not a url' }), ['SAT-INVALID']],
  ['satellite max zoom is not a whole number', withOver({ ...SAT_OK, EXPO_PUBLIC_MAP_SATELLITE_MAX_ZOOM: '16.5' }), ['SAT-MAXZOOM']],
  ['satellite max zoom out of range', withOver({ ...SAT_OK, EXPO_PUBLIC_MAP_SATELLITE_MAX_ZOOM: '40' }), ['SAT-MAXZOOM']],
];
for (const [name, env, expected] of NEG) {
  const r = run(env);
  const got = rules(r, 'error');
  check(!r.ok && expected.every((e) => got.includes(e)) && got.every((g) => expected.includes(g)), `rejects: ${name}`, `expected ${expected} got ${got}`);
}
check(run(withOver({ EXPO_PUBLIC_FEEDBACK: '1' }), { ...OPTS, allowFeedback: true }).ok, 'feedback on is accepted only with the explicit approval option');
check(rules(run(withOver({ EXPO_PUBLIC_GOOGLE_SIGN_IN: '1', EXPO_PUBLIC_APPLE_SIGN_IN: '1' })), 'warn').join() === 'PROVIDER-ON,PROVIDER-ON' && run(withOver({ EXPO_PUBLIC_GOOGLE_SIGN_IN: '1' })).ok, 'a provider sign-in flag is a warning, not an error');
check(rules(run(withOver({ EXPO_PUBLIC_SOMETHING_NEW: 'x' })), 'warn').join() === 'PUBLIC-UNKNOWN', 'an unrecognised public variable is a warning');
check(run(withOver(SAT_OK)).ok && rules(run(withOver(SAT_OK))).length === 0, 'a complete satellite configuration (https, template, own attribution) is accepted with no finding');
check(run(withOver({ ...SAT_OK, EXPO_PUBLIC_MAP_SATELLITE_MAX_ZOOM: '17' })).ok, 'a valid satellite max zoom is accepted');
check(run(GOOD).ok && !rules(run(GOOD)).some((r) => r.startsWith('SAT-')), 'no satellite configuration at all is fine (the layer is optional)');
check(rules(run(withOver({ EXPO_PUBLIC_MAP_SATELLITE_ATTRIBUTION: 'Orphan credit' })), 'warn').join() === 'SAT-ORPHAN' && run(withOver({ EXPO_PUBLIC_MAP_SATELLITE_ATTRIBUTION: 'Orphan credit' })).ok, 'satellite attribution without a URL is a warning (no layer would be offered)');
check(rules(run(withOver({ ...SAT_OK, EXPO_PUBLIC_MAP_SATELLITE_URL: SAT_OK.EXPO_PUBLIC_MAP_SATELLITE_URL + '?key=synthetic' })), 'warn').join() === 'SAT-QUERY', 'a satellite URL with a query string is a warning, as for the street URL');
check(run(withOver({ EXPO_PUBLIC_QA_MOCK: '0', EXPO_PUBLIC_MAP_TILE_PLACEHOLDER: '0' })).ok, 'explicit zero values for the QA switches are accepted');
check(run(withOver({ NOT_PUBLIC_ANYTHING: 'sentinel-private' })).ok, 'variables without the public prefix are ignored by the rules');

// ---- key type drives credential transport (publishable keys are not JWTs)
check(publicKeyKind(GOOD.EXPO_PUBLIC_SUPABASE_ANON_KEY) === 'publishable' && publicKeyKind(jwt('anon')) === 'legacy-jwt', 'key kind: a publishable key and a legacy anon JWT are told apart');
check(['', 'abc', 'sb_publishable_', `${SECRET_FORM}syntheticSyntheticSynthetic01`, jwt('service_role'), jwt('authenticated')].every((k) => publicKeyKind(k) === null), 'key kind: every refused shape has no kind (so no credential form can be chosen for it)');

// ---- the repository's own QA environment is rejected (regression: the mock configuration can never pass as a beta configuration)
const qa = buildQaEnv({ PATH: '/usr/bin' }, 'http://192.168.0.5:54800');
check(buildQaEnv({ EXPO_PUBLIC_FEEDBACK: '1' }, 'http://192.168.0.5:54800').EXPO_PUBLIC_FEEDBACK === '0', 'the QA launcher environment forces app feedback OFF even when the parent sets it to 1');
const qaRes = run(qa);
check(!qaRes.ok && ['URL-LOCAL', 'KEY-MOCK', 'QA-MOCK', 'QA-PLACEHOLDER-TILES', 'QA-LEAFLET-BASE', 'ATTR-MOCK', 'QA-PLACEHOLDER-SATELLITE', 'SAT-LOCAL', 'SAT-NOT-HTTPS', 'SAT-ATTR-MOCK'].every((r) => rules(qaRes, 'error').includes(r)), 'the real QA launcher environment is rejected on every QA marker', JSON.stringify(rules(qaRes, 'error')));

// ---- findings never contain values
const SENT = { EXPO_PUBLIC_SUPABASE_ANON_KEY: `${SECRET_FORM}SENTINELVALUEABC123`, EXPO_PUBLIC_SUPABASE_URL: 'https://user:SENTINELPW@sentinelhost.example/?q=SENTINELQ', EXPO_PUBLIC_MAP_TILE_URL: 'https://u:SENTINELTILEPW@tiles.example/{z}/{x}/{y}.png', [`${SR_VAR}_X`]: 'SENTINELROLE' };
check(!/SENTINEL/i.test(JSON.stringify(run(SENT).findings)), 'findings carry rule ids, names and fixed messages only: no value (key, URL, credential) is ever echoed');

// ---- the CLI, in a constructed environment
const HOME = makeTempHome();
const cli = (over, args = []) => {
  const env = buildCleanEnv({ PATH: process.env.PATH, LANG: process.env.LANG }, HOME, over);
  const r = spawnSync(process.execPath, [new URL('./check-beta-config.mjs', import.meta.url).pathname, ...args], { env, encoding: 'utf8', cwd: HOME });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const goodCli = cli({ ...GOOD, EXPO_PUBLIC_SUPABASE_URL: 'https://xzzbcejgprilmolvdaes.supabase.co', SYNTHETIC_DECOY_SECRET: 'SENTINELDECOY' });
check(goodCli.code === 0 && /^OK: no errors/m.test(goodCli.out), 'CLI: a good configuration for the project recorded in ENVIRONMENT.md exits 0', goodCli.out);
check(/Legal content \(informational[^)]*not a backend or provider check\): NOT APPROVED/.test(goodCli.out) && /not ready privacy  status=unavailable/.test(goodCli.out) && goodCli.code === 0, 'CLI: reports the shipped legal pages as NOT APPROVED as information only (still exit 0, labelled as not a backend/provider check)');
check(/Legal content[^\n]*NOT APPROVED/.test(cli({ ...GOOD, EXPO_PUBLIC_QA_MOCK: '1' }).out) && cli({ ...GOOD, EXPO_PUBLIC_QA_MOCK: '1' }).code === 1, 'CLI: the legal line is informational and does not change a failing configuration result');
{ // legal readiness output can never imply approval for a record that fails the rule (fail-closed; shared parity fixtures are in the app unit tests)
  const { describeLegalReadiness, legalReadiness: lr } = await import('./legal-readiness.mjs');
  const rec = (o) => ({ status: 'approved', version: 'v1', approvedAt: '2030-01-01', body: ['Synthetic text.'], ...o });
  const bad = lr({ privacy: rec({ approvedAt: '2030-99-99' }), terms: rec({ body: ['Real text', 5] }), guidelines: rec({ kind: 'privacy' }) });
  const text = describeLegalReadiness(bad).join('\n');
  check(!bad.ready && /NOT APPROVED/.test(text) && bad.documents.every((d) => !d.ready && d.status === 'draft-not-approved') && (text.match(/recorded as approved but INVALID/g) ?? []).length === 3, 'legal readiness: records that merely say approved but fail the rule (impossible date, non-string text, wrong kind) are reported as NOT approved, never as approved', text);
  check(lr({ privacy: rec(), terms: rec(), guidelines: rec() }).ready && !lr(null).ready && !lr({}).ready && !lr({ privacy: rec(), terms: rec(), guidelines: 'approved' }).ready, 'legal readiness: all three valid records are ready; null, empty and a malformed record are not');
}
check(!/SENTINELDECOY/.test(goodCli.out) && !goodCli.out.includes(GOOD.EXPO_PUBLIC_SUPABASE_ANON_KEY) && !goodCli.out.includes('tiles.synthetic.example'), 'CLI: prints no value and ignores non-public variables');
const wrongProject = cli(GOOD);
check(wrongProject.code === 1 && /URL-WRONG-PROJECT/.test(wrongProject.out), 'CLI: a bundle for a different project than ENVIRONMENT.md exits 1', wrongProject.out);
const mockCli = cli({ ...GOOD, EXPO_PUBLIC_SUPABASE_ANON_KEY: 'qa-mock-anon-key', EXPO_PUBLIC_QA_MOCK: '1' });
check(mockCli.code === 1 && /KEY-MOCK/.test(mockCli.out) && /QA-MOCK/.test(mockCli.out) && /NOT READY/.test(mockCli.out), 'CLI: mock key and QA switch exit 1 with NOT READY');
check(cli({}).code === 1, 'CLI: an empty environment exits 1 (nothing configured is not ready)');
check(cli(GOOD, ['--bogus']).code === 2, 'CLI: an unknown option exits 2');
check(cli({ ...GOOD, EXPO_PUBLIC_SUPABASE_URL: 'https://xzzbcejgprilmolvdaes.supabase.co', EXPO_PUBLIC_FEEDBACK: '1' }, ['--allow-feedback']).code === 0, 'CLI: --allow-feedback is honoured');

// ---- source guards: the CLI copies only public variables and performs no I/O besides reading ENVIRONMENT.md
const src = readFileSync(new URL('./check-beta-config.mjs', import.meta.url), 'utf8');
check(/startsWith\('EXPO_PUBLIC_'\)/.test(src) && !/\bfetch\(|node:http|node:https|node:net|child_process|\.env\./.test(src.replace(/^\/\/.*$/gm, '')), 'CLI source: copies only EXPO_PUBLIC_* names and has no network or process-spawning code');
const lib = readFileSync(new URL('./beta-config.mjs', import.meta.url), 'utf8').replace(/^\/\/.*$/gm, '');
check(!/process\.env|\bfetch\(|node:(http|https|net|child_process|fs)/.test(lib), 'rules module: pure (no process.env, network, filesystem or process access)');

console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
