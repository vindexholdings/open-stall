#!/usr/bin/env node
// OS-BETA-FOUNDATION-01 (BR-2, restricted): READ-ONLY readiness diagnostic, run by the owner with the PUBLIC key. See scripts/beta-readiness.mjs for the exact
// allowlist, the reasons each request is considered read-only, and the limits. Claude has not run this against any hosted system.
//   (with the two public values set in your own shell) node scripts/verify-beta-readiness.mjs --confirm-project=<project ref from ENVIRONMENT.md> [--lat=<n> --lng=<n> --radius=<metres>]
// The tool never loads, locates or reads any env file.
// Reads only EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY. Exit 0 = ran, 1 = ran but a check came back UNKNOWN, 2 = refused before any request.
import { readFileSync } from 'node:fs';
import { assertProjectOrigin, assertPublicKey, formatReport, Refusal, runReadiness } from './beta-readiness.mjs';

const arg = (name) => process.argv.slice(2).find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const refuse = (msg) => { console.error(`Refused before any request: ${msg}`); process.exit(2); };
const known = ['confirm-project', 'lat', 'lng', 'radius'];
for (const a of process.argv.slice(2)) if (!known.some((k) => a.startsWith(`--${k}=`))) refuse(`unknown argument. Options: ${known.map((k) => `--${k}=`).join(' ')}`);

try {
  const expectedRef = readFileSync(new URL('../ENVIRONMENT.md', import.meta.url), 'utf8').match(/^Project ref:\s*([a-z0-9]{20})\b/m)?.[1];
  if (!expectedRef) refuse('the project ref could not be read from ENVIRONMENT.md.');
  if (arg('confirm-project') !== expectedRef) refuse('--confirm-project must equal the project ref recorded in ENVIRONMENT.md.');
  const origin = assertProjectOrigin(process.env.EXPO_PUBLIC_SUPABASE_URL, expectedRef);
  const key = assertPublicKey(process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
  const num = (name, lo, hi, dflt) => { const raw = arg(name); if (raw === undefined) return dflt; const n = Number(raw); if (!Number.isFinite(n) || n < lo || n > hi) refuse(`--${name} must be a number from ${lo} to ${hi}.`); return n; };
  const report = await runReadiness({ origin, expectedRef, key, lat: num('lat', -90, 90, 44.5263), lng: num('lng', -180, 180, -109.0565), radiusM: num('radius', 1, 100000, 100000) });
  console.log(formatReport(report));
  const unknown = [report.auth, ...Object.values(report.data)].some((x) => x.state === 'UNKNOWN');
  process.exit(unknown ? 1 : 0);
} catch (e) {
  if (e instanceof Refusal) refuse(e.message);
  console.error('The probe stopped on an unexpected error; no further requests were made.');
  process.exit(2);
}
