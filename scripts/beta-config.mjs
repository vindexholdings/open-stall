// OS-BETA-FOUNDATION-01 (BR-1): the rules a build configuration must satisfy before it can be a REAL beta build (hosted backend, no QA mock,
// licensed map). Pure and side-effect free: it takes a plain object of EXPO_PUBLIC_* values and returns findings. It never reads the process
// environment itself, never contacts anything, and its findings carry rule ids and variable NAMES only, never values (a value could be a key).
// It validates configuration text; it does not test the backend, the bundle or any provider, and it does not certify a licence.

import { Buffer } from 'node:buffer';
export const KNOWN_PUBLIC_VARS = [
  'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY', 'EXPO_PUBLIC_MAP_TILE_URL', 'EXPO_PUBLIC_MAP_ATTRIBUTION', 'EXPO_PUBLIC_MAP_TILE_PLACEHOLDER',
  'EXPO_PUBLIC_LEAFLET_BASE_URL', 'EXPO_PUBLIC_QA_MOCK', 'EXPO_PUBLIC_GOOGLE_SIGN_IN', 'EXPO_PUBLIC_APPLE_SIGN_IN', 'EXPO_PUBLIC_REWARDS_PROGRESS', 'EXPO_PUBLIC_FEEDBACK',
];
const MOCK_KEYS = new Set(['mock-anon-key-not-real', 'qa-mock-anon-key']);
const SECRETISH_NAME = /(SERVICE_?ROLE|SECRET|PRIVATE|PASSWORD|PASSWD|TOKEN|CREDENTIAL)/i;
const OSM_DEV_HOSTS = [/^tile\.openstreetmap\.org$/i, /^[abc]\.tile\.openstreetmap\.org$/i, /^tile\.osm\.org$/i];

const isSet = (v) => typeof v === 'string' && v.trim() !== '';
function parseUrl(v) { try { return new URL(v); } catch { return null; } }
function hostClass(host) {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan') || !h.includes('.') && !h.includes(':')) return 'local';
  if (h === '::1' || h === '::' || h.startsWith('fe80:') || h.startsWith('fc') && h.includes(':') || h.startsWith('fd') && h.includes(':')) return 'local';
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)) return 'local';
  }
  if (/(^|[.-])mock([.-]|$)/.test(h)) return 'local';
  return 'public';
}
function jwtRole(key) {
  const parts = key.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return typeof payload === 'object' && payload ? String(payload.role ?? '') : null;
  } catch { return null; }
}

/** Classifies a value that is supposed to be the PUBLIC key. Returns null when it looks acceptable, else { level, rule, message } (never the value). */
export function publicKeyProblem(key) {
  if (MOCK_KEYS.has(key) || /mock/i.test(key)) return { level: 'error', rule: 'KEY-MOCK', message: 'The key is a mock/placeholder key.' };
  if (/^sb_secret_/i.test(key)) return { level: 'error', rule: 'KEY-PRIVILEGED', message: 'The key has the form of a privileged secret key. Only the public (publishable) key may be bundled.' };
  if (key.split('.').length === 3) {
    const role = jwtRole(key);
    if (role === null) return { level: 'warn', rule: 'KEY-FORMAT', message: 'The key looks like a JWT but its payload cannot be read; confirm it is the public key.' };
    if (role !== 'anon') return { level: 'error', rule: 'KEY-PRIVILEGED', message: 'The key is a JWT whose role is not the public anon role.' };
    return null;
  }
  if (!/^sb_publishable_/i.test(key)) return { level: 'warn', rule: 'KEY-FORMAT', message: 'The key is neither a publishable key nor a JWT; confirm it is the public key.' };
  return null;
}

/**
 * @param {Record<string,string|undefined>} env  EXPO_PUBLIC_* values (others are ignored)
 * @param {{ expectedProjectRef?: string, allowFeedback?: boolean, allowedSupabaseHosts?: string[] }} [opts]
 * @returns {{ ok: boolean, findings: { level: 'error'|'warn', rule: string, vars: string[], message: string }[] }}
 */
export function validateBetaConfig(env, opts = {}) {
  const findings = [];
  const add = (level, rule, vars, message) => findings.push({ level, rule, vars, message });
  const v = (n) => (typeof env[n] === 'string' ? env[n] : undefined);

  // --- backend URL
  const URLV = 'EXPO_PUBLIC_SUPABASE_URL';
  if (!isSet(v(URLV))) add('error', 'URL-MISSING', [URLV], 'The backend URL is not set, so the app has no hosted backend.');
  else {
    const u = parseUrl(v(URLV).trim());
    if (!u) add('error', 'URL-INVALID', [URLV], 'The backend URL is not a valid URL.');
    else {
      if (u.protocol !== 'https:') add('error', 'URL-NOT-HTTPS', [URLV], 'The backend URL must be https.');
      if (u.username || u.password || u.search || u.hash) add('error', 'URL-EXTRAS', [URLV], 'The backend URL must not carry credentials, a query or a fragment.');
      if (hostClass(u.hostname) === 'local') add('error', 'URL-LOCAL', [URLV], 'The backend URL points at a local, private or mock host.');
      else {
        const host = u.hostname.toLowerCase();
        const allowed = (opts.allowedSupabaseHosts ?? []).map((h) => h.toLowerCase());
        if (!host.endsWith('.supabase.co') && !allowed.includes(host)) add('error', 'URL-NOT-SUPABASE', [URLV], 'The backend host is not a supabase.co project host and is not explicitly allowed.');
        if (opts.expectedProjectRef && host !== `${opts.expectedProjectRef.toLowerCase()}.supabase.co`) add('error', 'URL-WRONG-PROJECT', [URLV], 'The backend host is not the project recorded in ENVIRONMENT.md.');
      }
    }
  }

  // --- public key
  const KEYV = 'EXPO_PUBLIC_SUPABASE_ANON_KEY';
  const key = v(KEYV)?.trim();
  if (!isSet(key)) add('error', 'KEY-MISSING', [KEYV], 'The public key is not set.');
  else {
    const p = publicKeyProblem(key);
    if (p) add(p.level, p.rule, [KEYV], p.message);
  }

  // --- anything public that is named like a secret, or unexpected
  for (const name of Object.keys(env)) {
    if (!name.startsWith('EXPO_PUBLIC_') || !isSet(env[name])) continue;
    if (SECRETISH_NAME.test(name)) add('error', 'PUBLIC-SECRETISH', [name], 'A bundled (public) variable is named like a secret. Public variables are readable by every user.');
    else if (!KNOWN_PUBLIC_VARS.includes(name)) add('warn', 'PUBLIC-UNKNOWN', [name], 'An unrecognised public variable is set; confirm it is intended to ship in the app.');
  }

  // --- QA / local-only switches
  const qa = v('EXPO_PUBLIC_QA_MOCK');
  if (isSet(qa) && qa.trim() !== '0') add('error', 'QA-MOCK', ['EXPO_PUBLIC_QA_MOCK'], 'The QA mock switch is on (it shows the synthetic test account).');
  if (v('EXPO_PUBLIC_MAP_TILE_PLACEHOLDER')?.trim() === '1') add('error', 'QA-PLACEHOLDER-TILES', ['EXPO_PUBLIC_MAP_TILE_PLACEHOLDER'], 'The flat QA placeholder-tile switch is on.');
  if (isSet(v('EXPO_PUBLIC_LEAFLET_BASE_URL'))) add('error', 'QA-LEAFLET-BASE', ['EXPO_PUBLIC_LEAFLET_BASE_URL'], 'A local map-library base is set; it replaces the integrity-pinned library and is for local QA only.');

  // --- map tiles and attribution
  const TILEV = 'EXPO_PUBLIC_MAP_TILE_URL';
  if (!isSet(v(TILEV))) add('error', 'TILE-DEFAULT-DEV', [TILEV], 'No tile URL is set, so the app falls back to the OpenStreetMap development tile server, which is not for production use.');
  else {
    const raw = v(TILEV).trim();
    const t = parseUrl(raw.replace('{z}', '0').replace('{x}', '0').replace('{y}', '0'));
    if (!t) add('error', 'TILE-INVALID', [TILEV], 'The tile URL is not a valid URL.');
    else {
      if (t.protocol !== 'https:') add('error', 'TILE-NOT-HTTPS', [TILEV], 'The tile URL must be https.');
      if (t.username || t.password) add('error', 'TILE-CREDENTIALS', [TILEV], 'The tile URL must not carry a username or password.');
      if (!['{z}', '{x}', '{y}'].every((p) => raw.includes(p))) add('error', 'TILE-TEMPLATE', [TILEV], 'The tile URL must contain the {z}, {x} and {y} placeholders.');
      if (hostClass(t.hostname) === 'local') add('error', 'TILE-LOCAL', [TILEV], 'The tile URL points at a local, private or mock host.');
      if (OSM_DEV_HOSTS.some((re) => re.test(t.hostname))) add('error', 'TILE-OSM-DEV', [TILEV], 'The tile URL is the OpenStreetMap development tile server; its policy does not support relying on it for a production app.');
      if (t.search) add('warn', 'TILE-QUERY', [TILEV], 'The tile URL carries a query string (for example an access key). Confirm it is a public key restricted to this app, because it ships in the bundle.');
    }
  }
  const ATTRV = 'EXPO_PUBLIC_MAP_ATTRIBUTION';
  if (!isSet(v(ATTRV))) add('error', 'ATTR-MISSING', [ATTRV], 'No map attribution text is set. Map data and tile licences require visible attribution.');
  else if (/mock|placeholder|qa\b/i.test(v(ATTRV))) add('error', 'ATTR-MOCK', [ATTRV], 'The attribution text is the QA mock text.');

  // --- features that must stay off unless explicitly approved
  if (v('EXPO_PUBLIC_REWARDS_PROGRESS')?.trim() === 'live') add('error', 'REWARDS-ON', ['EXPO_PUBLIC_REWARDS_PROGRESS'], 'Rewards progress is switched on; rewards stay disabled outside explicit disposable fixtures.');
  if (v('EXPO_PUBLIC_FEEDBACK')?.trim() === '1' && !opts.allowFeedback) add('error', 'FEEDBACK-ON', ['EXPO_PUBLIC_FEEDBACK'], 'App feedback is switched on, but its backend functions are not in the applied migrations. Allow it only after the backend is approved and deployed.');
  for (const n of ['EXPO_PUBLIC_GOOGLE_SIGN_IN', 'EXPO_PUBLIC_APPLE_SIGN_IN']) {
    if (v(n)?.trim() === '1') add('warn', 'PROVIDER-ON', [n], 'A third-party sign-in flag is on; the recorded setup has this provider unconfigured. Confirm the provider is configured before shipping it.');
  }

  return { ok: !findings.some((f) => f.level === 'error'), findings };
}
