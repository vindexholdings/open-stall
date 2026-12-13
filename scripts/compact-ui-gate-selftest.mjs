// Negative regression for BR-11A C2: a missing, syntactically invalid or non-callable acceptance module must be refused, and the harness
// must not swallow that error. Uses only temporary files; no browser, network or credentials.
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadAcceptance } from './compact-ui-gate.mjs';

let failed = 0;
const check = (ok, name) => { console.log(`${ok ? 'ok' : 'FAIL'} - ${name}`); if (!ok) failed++; };
const rejects = async (p) => { try { await p; return false; } catch { return true; } };
const dir = mkdtempSync(join(tmpdir(), 'compact-gate-'));
try {
  check(await rejects(loadAcceptance(pathToFileURL(join(dir, 'missing.mjs')).href)), 'a missing acceptance module is refused');
  writeFileSync(join(dir, 'bad-syntax.mjs'), 'export async function runAcceptance( {');
  check(await rejects(loadAcceptance(pathToFileURL(join(dir, 'bad-syntax.mjs')).href)), 'a syntactically invalid acceptance module is refused');
  writeFileSync(join(dir, 'bad-import.mjs'), "import './does-not-exist.mjs'; export async function runAcceptance() {}");
  check(await rejects(loadAcceptance(pathToFileURL(join(dir, 'bad-import.mjs')).href)), 'an acceptance module with a failing import is refused');
  writeFileSync(join(dir, 'no-export.mjs'), 'export const runAcceptance = 1;');
  check(await rejects(loadAcceptance(pathToFileURL(join(dir, 'no-export.mjs')).href)), 'a non-callable runAcceptance is refused');
  writeFileSync(join(dir, 'good.mjs'), 'export async function runAcceptance() {}');
  check(typeof (await loadAcceptance(pathToFileURL(join(dir, 'good.mjs')).href)) === 'function', 'a valid module loads');
  const real = await loadAcceptance(new URL('./compact-ui-acceptance.mjs', import.meta.url).href);
  check(typeof real === 'function', 'the real acceptance module loads and exports runAcceptance');
} finally { rmSync(dir, { recursive: true, force: true }); }

const h = readFileSync(new URL('./e2e-compact-ui.mjs', import.meta.url), 'utf8');
check(/loadAcceptance\(/.test(h) && !/\.catch\(\(\) => \(\{ runAcceptance: null/.test(h) && !/not present yet/.test(h), 'harness: the AFTER phase loads acceptance through the fail-closed gate (no swallowed import error)');
check(/PHASE === 'after'[\s\S]{0,400}await loadAcceptance\(/.test(h), 'harness: acceptance is mandatory in the default AFTER phase (only the explicit BEFORE capture may omit it)');
process.exit(failed ? 1 : 0);
