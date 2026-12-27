// OS-BETA-FOUNDATION-01 (BR-2, restricted): a READ-ONLY readiness diagnostic for the hosted project, run by the OWNER on their own machine with the PUBLIC key.
// Nothing here has been run against a hosted system by Claude; the tests use synthetic fakes only.
//
// What it may do is a closed allowlist (see ALLOWED_REQUESTS). Every request goes through readOnlyFetch(), which refuses anything not on the list,
// refuses any other URL, never follows redirects, never sends a credential other than the public key, and never returns or prints the key.
//   * GET  /auth/v1/settings                       public Auth settings document. Read-only by HTTP GET semantics (vendor service; there is no SQL in this
//                                                  repository to review). It reports provider flags and sign-up/confirmation switches only. It does NOT show the
//                                                  Site URL, redirect list, SMTP or rate limits: those stay UNKNOWN.
//   * POST /rest/v1/rpc/nearby_locations           SQL reviewed: `stable` SECURITY DEFINER SELECT, defined once in 20261004000002_public_access.sql.
//   * POST /rest/v1/rpc/nearest_verified_location  SQL reviewed: `stable` SECURITY DEFINER SELECT, defined once in the same migration.
// The selftest re-reads those migrations and FAILS if either function is redefined, becomes non-stable, or its body contains a write verb, so a
// change forces a new review before this allowlist can be trusted again.
//
// It never invokes feedback, rewards, account, moderation or any mutation function, never signs up or signs in, never uses a service-role key,
// and accepts no arbitrary URL: the host must be exactly <project ref>.supabase.co for the ref recorded in ENVIRONMENT.md.
import { publicKeyKind, publicKeyProblem } from './beta-config.mjs';

export const REVIEWED_RPCS = {
  nearby_locations: { migration: '20261004000002_public_access.sql', params: { p_lat: 'number', p_lng: 'number', p_radius_m: 'number', p_limit: 'number', p_verified_only: 'boolean' } },
  nearest_verified_location: { migration: '20261004000002_public_access.sql', params: { p_lat: 'number', p_lng: 'number', p_max_m: 'number' } },
};
export const ALLOWED_REQUESTS = [
  { method: 'GET', path: '/auth/v1/settings' },
  ...Object.keys(REVIEWED_RPCS).map((fn) => ({ method: 'POST', path: `/rest/v1/rpc/${fn}`, rpc: fn })),
];
export const LIMITATIONS = [
  'Public counts are what the anonymous read functions return: capped at 100 rows per call and limited to restrooms the public may see. They are NOT total counts and say nothing about hidden candidates or pending items.',
  'The Auth settings document is not the dashboard: it does not show the Site URL, redirect list, custom SMTP or email rate limits. Those are UNKNOWN here and need the owner to read the dashboard.',
  'Whether the feedback and rewards backend functions are deployed is UNKNOWN: they are deliberately not invoked, because invoking an unreviewed function could write or be rate-limited.',
  'This does not test sign-up, sign-in, check-in, favorites, moderation, the map provider or any licence. It certifies nothing about vendors or legal terms.',
];

const MAX_BODY = 2_000_000;
const TIMEOUT_MS = 15_000;

export class Refusal extends Error {}

/** Validates the project URL: https, exactly <expectedRef>.supabase.co, no credentials/port/path/query/fragment. Returns the origin. */
export function assertProjectOrigin(raw, expectedRef) {
  if (!/^[a-z0-9]{20}$/.test(expectedRef ?? '')) throw new Refusal('The expected project ref is not a 20-character ref.');
  let u;
  try { u = new URL(String(raw ?? '').trim()); } catch { throw new Refusal('The backend URL is not a valid URL.'); }
  if (u.protocol !== 'https:') throw new Refusal('The backend URL must be https.');
  if (u.username || u.password || u.port || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) throw new Refusal('The backend URL must be a bare origin (no credentials, port, path, query or fragment).');
  if (u.hostname.toLowerCase() !== `${expectedRef}.supabase.co`) throw new Refusal('The backend host is not the project recorded in ENVIRONMENT.md.');
  return u.origin;
}

/** Validates the key: must exist and be a PUBLIC key (never a mock or a privileged key). Returns the trimmed key. */
export function assertPublicKey(raw) {
  const key = typeof raw === 'string' ? raw : '';
  if (!key.trim()) throw new Refusal('The public key is not set.');
  // Not trimmed: the value that is validated is exactly the value that would be sent.
  const p = publicKeyProblem(key); // fail closed: ANY problem (including shape problems) refuses
  if (p) throw new Refusal(`The key was refused (${p.rule}).`);
  return key;
}

function checkBody(rpc, body) {
  const spec = REVIEWED_RPCS[rpc].params;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Refusal('RPC body must be an object.');
  for (const [k, val] of Object.entries(body)) {
    if (!(k in spec)) throw new Refusal(`RPC argument ${k} is not allowed.`);
    if (typeof val !== spec[k] || (spec[k] === 'number' && !Number.isFinite(val))) throw new Refusal(`RPC argument ${k} has the wrong type.`);
  }
}

/**
 * The only door to the network. `fetchImpl` is injectable so tests can use synthetic fakes. The boundary itself enforces the validated exact project
 * origin (for `expectedRef`) and a structurally valid public key: a direct library call with any other host or key throws before a request can exist.
 */
export function readOnlyFetch({ origin: rawOrigin, expectedRef, key: rawKey, fetchImpl = globalThis.fetch }) {
  const origin = assertProjectOrigin(rawOrigin, expectedRef);
  const key = assertPublicKey(rawKey);
  // Headers follow the validated key TYPE. A publishable key is not a JWT: it goes only in `apikey` and is never sent as a Bearer token
  // (Supabase API-key docs, "known limitations"). Only a validated legacy anon-role JWT keeps the documented legacy Authorization form.
  const legacyJwt = publicKeyKind(key) === 'legacy-jwt';
  const headers = (post) => ({ apikey: key, ...(legacyJwt ? { Authorization: `Bearer ${key}` } : {}), ...(post ? { 'Content-Type': 'application/json' } : {}) });
  return async function call(method, path, body) {
    const rule = ALLOWED_REQUESTS.find((r) => r.method === method && r.path === path);
    if (!rule) throw new Refusal(`${method} ${path} is not on the read-only allowlist.`);
    if (rule.rpc) checkBody(rule.rpc, body ?? {});
    else if (body !== undefined) throw new Refusal('A GET request must not have a body.');
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
    try {
      const res = await fetchImpl(`${origin}${path}`, { method, headers: headers(method === 'POST'), body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined, redirect: 'error', signal: ac.signal });
      const text = (await res.text()).slice(0, MAX_BODY);
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: res.status, json };
    } finally { clearTimeout(timer); }
  };
}

const UNKNOWN = (why) => ({ state: 'UNKNOWN', why });
const httpWhy = (r) => `HTTP ${r.status}`;

/** Runs the allowlisted checks and returns a plain report (no key, no row content: aggregates only). */
export async function runReadiness({ origin, expectedRef, key, fetchImpl, lat = 44.5263, lng = -109.0565, radiusM = 100000 }) {
  const call = readOnlyFetch({ origin, expectedRef, key, fetchImpl }); // throws Refusal before any request on a bad origin or key
  const safe = async (fn) => { try { return await fn(); } catch (e) { return { error: e instanceof Refusal ? 'refused' : 'network or timeout' }; } };
  const report = { auth: {}, data: {}, unknown: [] };

  // Auth settings
  const a = await safe(() => call('GET', '/auth/v1/settings'));
  if (a.error || a.status !== 200 || typeof a.json !== 'object' || a.json === null || Array.isArray(a.json)) report.auth = UNKNOWN(a.error ?? httpWhy(a));
  else {
    const j = a.json; const ext = typeof j.external === 'object' && j.external ? j.external : {};
    const bool = (v) => (typeof v === 'boolean' ? v : 'UNKNOWN');
    report.auth = { state: 'OK', signupDisabled: bool(j.disable_signup), emailConfirmationRequired: typeof j.mailer_autoconfirm === 'boolean' ? !j.mailer_autoconfirm : 'UNKNOWN', providers: { email: bool(ext.email), google: bool(ext.google), apple: bool(ext.apple) } };
  }

  // Public data (aggregates only)
  const near = async (verifiedOnly) => safe(() => call('POST', '/rest/v1/rpc/nearby_locations', { p_lat: lat, p_lng: lng, p_radius_m: radiusM, p_limit: 100, p_verified_only: verifiedOnly }));
  const all = await near(false);
  if (all.error || all.status !== 200 || !Array.isArray(all.json)) report.data.nearby = UNKNOWN(all.error ?? httpWhy(all));
  else {
    const rows = all.json;
    const verified = rows.filter((r) => r && r.verification === 'verified').length;
    report.data.nearby = { state: 'OK', returned: rows.length, cappedAt100: rows.length >= 100, verified, unverified: rows.filter((r) => r && r.verification === 'unverified').length, withSourceAttribution: rows.filter((r) => r && typeof r.attribution === 'string' && r.attribution.trim() !== '').length };
  }
  const ver = await near(true);
  if (ver.error || ver.status !== 200 || !Array.isArray(ver.json)) report.data.verifiedOnly = UNKNOWN(ver.error ?? httpWhy(ver));
  else report.data.verifiedOnly = { state: 'OK', returned: ver.json.length, cappedAt100: ver.json.length >= 100 };
  const nv = await safe(() => call('POST', '/rest/v1/rpc/nearest_verified_location', { p_lat: lat, p_lng: lng, p_max_m: radiusM }));
  if (nv.error || nv.status !== 200 || !Array.isArray(nv.json)) report.data.nearestVerified = UNKNOWN(nv.error ?? httpWhy(nv));
  else report.data.nearestVerified = { state: 'OK', found: nv.json.length > 0 };

  // Deliberately not probed
  report.unknown = [
    'Site URL and redirect list', 'Custom SMTP and email rate limits', 'Supabase plan tier, pausing and backups',
    'Whether the feedback functions (submit_feedback, list_my_feedback, get_my_feedback) are deployed', 'Whether the rewards progress function is deployed',
    'Hidden-candidate and pending-item counts', 'Map provider, licence and attribution terms',
  ];
  return report;
}

const fmt = (x) => (x && x.state === 'UNKNOWN' ? `UNKNOWN (${x.why})` : null);
export function formatReport(r) {
  const L = [];
  L.push('Beta readiness probe: read-only, public key, allowlisted requests only. Aggregates only; no row content and no key is printed.');
  L.push('');
  L.push('Auth settings document');
  if (fmt(r.auth)) L.push(`  ${fmt(r.auth)}`);
  else {
    L.push(`  sign-up disabled: ${r.auth.signupDisabled}`);
    L.push(`  email confirmation required: ${r.auth.emailConfirmationRequired}`);
    L.push(`  providers enabled: email=${r.auth.providers.email} google=${r.auth.providers.google} apple=${r.auth.providers.apple}`);
  }
  L.push('');
  L.push('Public restrooms around the chosen centre (what an anonymous visitor can see)');
  const n = r.data.nearby;
  if (fmt(n)) L.push(`  nearby: ${fmt(n)}`);
  else L.push(`  returned ${n.returned}${n.cappedAt100 ? ' (CAPPED at 100: at least this many)' : ''}; verified ${n.verified}; unverified ${n.unverified}; with source attribution ${n.withSourceAttribution}`);
  const v = r.data.verifiedOnly;
  L.push(fmt(v) ? `  verified-only: ${fmt(v)}` : `  verified-only returned ${v.returned}${v.cappedAt100 ? ' (CAPPED at 100)' : ''}`);
  const nv = r.data.nearestVerified;
  L.push(fmt(nv) ? `  nearest verified: ${fmt(nv)}` : `  nearest verified within the radius: ${nv.found ? 'found' : 'none'}`);
  L.push('');
  L.push('UNKNOWN by design (not probed):');
  for (const u of r.unknown) L.push(`  - ${u}`);
  L.push('');
  L.push('Limits:');
  for (const l of LIMITATIONS) L.push(`  - ${l}`);
  return L.join('\n');
}
