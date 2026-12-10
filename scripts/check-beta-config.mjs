#!/usr/bin/env node
// OS-BETA-FOUNDATION-01 (BR-1): checks the EXPO_PUBLIC_* configuration meant for a beta build against scripts/beta-config.mjs.
// Usage (values are read from the environment you give it; nothing is fetched, built or contacted):
//   node --env-file=<file of the build's public variables> scripts/check-beta-config.mjs [--allow-feedback] [--allow-host=<host>]
// Only variables whose names start with EXPO_PUBLIC_ are copied from the environment; every other variable is ignored and never printed.
// Output lists rule ids, variable NAMES and fixed messages, never values. Exit 0 = no errors, 1 = errors, 2 = bad usage.
import { readFileSync } from 'node:fs';
import { validateBetaConfig } from './beta-config.mjs';
import { describeLegalReadiness, legalReadiness, readShippedRecords } from './legal-readiness.mjs';

const args = process.argv.slice(2);
const known = (a) => a === '--allow-feedback' || a.startsWith('--allow-host=');
const bad = args.find((a) => !known(a));
if (bad) { console.error(`Unknown option ${bad.startsWith('--') ? bad.split('=')[0] : '(argument)'}. Options: --allow-feedback, --allow-host=<host>.`); process.exit(2); }

const publicEnv = {};
for (const [k, val] of Object.entries(process.env)) if (k.startsWith('EXPO_PUBLIC_')) publicEnv[k] = val;

// The project this repository is bound to (ENVIRONMENT.md "Project ref:"); a bundle for any other project is rejected.
let expectedProjectRef;
try { expectedProjectRef = readFileSync(new URL('../ENVIRONMENT.md', import.meta.url), 'utf8').match(/^Project ref:\s*([a-z0-9]{20})\b/m)?.[1]; } catch { /* reported below */ }
if (!expectedProjectRef) { console.error('Could not read the project ref from ENVIRONMENT.md; refusing to continue.'); process.exit(2); }

const allowedSupabaseHosts = args.filter((a) => a.startsWith('--allow-host=')).map((a) => a.slice('--allow-host='.length)).filter(Boolean);
const result = validateBetaConfig(publicEnv, { expectedProjectRef, allowFeedback: args.includes('--allow-feedback'), allowedSupabaseHosts });

console.log('Beta build configuration check (configuration text only; no backend, bundle or provider was contacted or tested)');
for (const f of result.findings) console.log(`${f.level === 'error' ? 'ERROR' : 'WARN '} ${f.rule}  [${f.vars.join(', ')}]  ${f.message}`);
const errors = result.findings.filter((f) => f.level === 'error').length;
const warns = result.findings.length - errors;
console.log(result.ok ? `OK: no errors (${warns} warning${warns === 1 ? '' : 's'}).` : `NOT READY: ${errors} error${errors === 1 ? '' : 's'}, ${warns} warning${warns === 1 ? '' : 's'}.`);
// Informational only: it never changes the exit code (an unapproved legal page is a content gate, not a configuration error).
for (const line of describeLegalReadiness(legalReadiness(readShippedRecords()))) console.log(line);
console.log('Limits: this does not prove the backend works, that the licence terms are met, or that the built app matches these values.');
process.exit(result.ok ? 0 : 1);
