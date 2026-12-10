// OS-BETA-LEGAL-PREP-01 (BR-6): reports whether the legal pages shipped in the app are owner-approved. INFORMATIONAL: it reads only the local records
// file (apps/mobile/src/legal/records.json), contacts nothing, and says nothing about any backend, provider or hosted gate. It never approves anything.
// The rule mirrors consentEligibility() in apps/mobile/src/legal/documents.ts (a test runs both on the same fixtures so they cannot drift).
import { readFileSync } from 'node:fs';

export const LEGAL_KINDS = ['privacy', 'terms', 'guidelines'];

export function legalReadiness(records) {
  const documents = LEGAL_KINDS.map((kind) => {
    const r = records?.[kind];
    const reasons = [];
    if (!r || typeof r !== 'object') reasons.push('record-missing');
    else {
      if (r.status !== 'approved') reasons.push('not-approved');
      if (typeof r.version !== 'string' || r.version.trim() === '') reasons.push('no-version');
      if (typeof r.approvedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.approvedAt)) reasons.push('no-approval-date');
      if (!Array.isArray(r.body) || r.body.every((p) => typeof p !== 'string' || p.trim() === '')) reasons.push('no-text');
    }
    return { kind, status: r && typeof r === 'object' ? String(r.status) : 'missing', ready: reasons.length === 0, reasons };
  });
  return { ready: documents.every((d) => d.ready), documents };
}

export function readShippedRecords() {
  return JSON.parse(readFileSync(new URL('../apps/mobile/src/legal/records.json', import.meta.url), 'utf8'));
}

export function describeLegalReadiness(result) {
  const lines = [`Legal content (informational; reads the local records only, not a backend or provider check): ${result.ready ? 'APPROVED' : 'NOT APPROVED'}`];
  for (const d of result.documents) lines.push(`  ${d.ready ? 'ready    ' : 'not ready'} ${d.kind}  status=${d.status}${d.reasons.length ? `  (${d.reasons.join(', ')})` : ''}`);
  if (!result.ready) lines.push('  The owner must supply and approve the text, a version and an approval date; a real consent step also needs the separate owner decision recorded in docs/BETA_FOUNDATION.md section 7.');
  return lines;
}
