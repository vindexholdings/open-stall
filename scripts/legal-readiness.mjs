// OS-BETA-LEGAL-PREP-01 (BR-6): reports whether the legal pages shipped in the app are owner-approved. INFORMATIONAL: it reads only the local records
// file (apps/mobile/src/legal/records.json), contacts nothing, and says nothing about any backend, provider or hosted gate. It never approves anything.
// The rule mirrors consentEligibility() in apps/mobile/src/legal/documents.ts (a test runs both on the same fixtures so they cannot drift).
import { readFileSync } from 'node:fs';

export const LEGAL_KINDS = ['privacy', 'terms', 'guidelines'];

/** A real calendar date written YYYY-MM-DD (2030-99-99 and 2031-02-29 are rejected). Mirrors isRealDate() in documents.ts. */
export function isRealDate(v) {
  if (typeof v !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
  if (y < 2000) return false;
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** FAIL CLOSED readiness of ONE record under its key. Mirrors consentEligibility() in documents.ts (shared parity fixtures run both). Takes untrusted input. */
export function documentReadiness(key, r) {
  if (typeof r !== 'object' || r === null || Array.isArray(r)) return { ready: false, reasons: ['invalid-record'] };
  const reasons = [];
  if (r.kind === undefined ? !LEGAL_KINDS.includes(key) : !LEGAL_KINDS.includes(r.kind)) reasons.push('invalid-kind');
  else if (r.kind !== undefined && r.kind !== key) reasons.push('kind-mismatch');
  if (r.status !== 'approved') reasons.push('not-approved');
  if (typeof r.version !== 'string' || r.version.trim() === '') reasons.push('no-version');
  if (!isRealDate(r.approvedAt)) reasons.push('no-approval-date');
  if (!Array.isArray(r.body) || !r.body.some((p) => typeof p === 'string' && p.trim() !== '')) reasons.push('no-text');
  if (Array.isArray(r.body) && r.body.some((p) => typeof p !== 'string')) reasons.push('invalid-text');
  return { ready: reasons.length === 0, reasons };
}

export function legalReadiness(records) {
  const documents = LEGAL_KINDS.map((kind) => {
    const r = records && typeof records === 'object' ? records[kind] : undefined;
    const { ready, reasons } = documentReadiness(kind, r);
    // The status shown can never imply approval for a record that failed the rule: a record that merely SAYS approved is reported as unapproved.
    const recorded = r && typeof r === 'object' && typeof r.status === 'string' ? r.status : 'missing';
    const status = ready ? 'approved' : recorded === 'unavailable' ? 'unavailable' : recorded === 'missing' ? 'missing' : 'draft-not-approved';
    return { kind, status, recorded, ready, reasons };
  });
  return { ready: documents.every((d) => d.ready), documents };
}

export function readShippedRecords() {
  return JSON.parse(readFileSync(new URL('../apps/mobile/src/legal/records.json', import.meta.url), 'utf8'));
}

export function describeLegalReadiness(result) {
  const lines = [`Legal content (informational; reads the local records only, not a backend or provider check): ${result.ready ? 'APPROVED' : 'NOT APPROVED'}`];
  for (const d of result.documents) lines.push(`  ${d.ready ? 'ready    ' : 'not ready'} ${d.kind}  status=${d.status}${d.reasons.length ? `  (${d.reasons.join(', ')})` : ''}${!d.ready && d.recorded === 'approved' ? '  recorded as approved but INVALID, treated as not approved' : ''}`);
  if (!result.ready) lines.push('  The owner must supply and approve the text, a version and an approval date; a real consent step also needs the separate owner decision recorded in docs/BETA_FOUNDATION.md section 7.');
  return lines;
}
