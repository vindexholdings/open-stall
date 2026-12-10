import raw from './records.json';

/**
 * OS-BETA-LEGAL-PREP-01 (BR-6): the legal documents a person can read in the app, as DATA. Every shipped record is "unavailable": the approved
 * text, version and approval belong to the owner and are NOT supplied yet, so nothing here is, or can be mistaken for, approved legal text.
 * Read-only and local: no network, no storage, no identifier, no consent capture. The pure eligibility rules below exist only so a FUTURE
 * consent flow has a tested contract; nothing in the app uses them to block, gate or record anything.
 */
export type LegalKind = 'privacy' | 'terms' | 'guidelines';
export const LEGAL_KINDS: readonly LegalKind[] = ['privacy', 'terms', 'guidelines'];

/** draft: text exists but is not approved. unavailable: no text supplied yet. approved: the owner approved exactly this version. */
export type LegalStatus = 'draft' | 'unavailable' | 'approved';

export type LegalRecord = {
  kind: LegalKind;
  title: string;
  status: LegalStatus;
  version: string | null;
  /** ISO date (YYYY-MM-DD) the owner approved this version; null until approved. */
  approvedAt: string | null;
  /** Paragraphs of plain text (never markup). Empty until text is supplied. */
  body: string[];
  /** What the owner still has to supply (shown while the status is not approved). */
  missing: string[];
};

export const isLegalKind = (v: unknown): v is LegalKind => typeof v === 'string' && (LEGAL_KINDS as readonly string[]).includes(v);

const STATUSES: readonly string[] = ['draft', 'unavailable', 'approved'];
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string');

/** Validates the shape of the records (a malformed edit fails loudly in tests and at startup instead of rendering something half-right). */
export function parseLegalRecords(input: unknown): Record<LegalKind, LegalRecord> {
  if (typeof input !== 'object' || input === null) throw new Error('legal records: not an object');
  const out = {} as Record<LegalKind, LegalRecord>;
  for (const kind of LEGAL_KINDS) {
    const r = (input as Record<string, unknown>)[kind] as Record<string, unknown> | undefined;
    if (!r || typeof r !== 'object') throw new Error(`legal records: ${kind} missing`);
    // A record may omit `kind` (the key supplies it) but may never name a different one: that would silently show one document under another's name.
    if ('kind' in r && r.kind !== kind) throw new Error(`legal records: ${kind} names a different kind`);
    if (typeof r.title !== 'string' || r.title.trim() === '') throw new Error(`legal records: ${kind} title`);
    if (typeof r.status !== 'string' || !STATUSES.includes(r.status)) throw new Error(`legal records: ${kind} status`);
    if (!(r.version === null || typeof r.version === 'string')) throw new Error(`legal records: ${kind} version`);
    if (!(r.approvedAt === null || typeof r.approvedAt === 'string')) throw new Error(`legal records: ${kind} approvedAt`);
    if (!strings(r.body) || !strings(r.missing)) throw new Error(`legal records: ${kind} text`);
    out[kind] = { kind, title: r.title, status: r.status as LegalStatus, version: r.version, approvedAt: r.approvedAt, body: r.body, missing: r.missing };
  }
  return out;
}

export const LEGAL_DOCUMENTS: Readonly<Record<LegalKind, LegalRecord>> = Object.freeze(parseLegalRecords(raw));

/** A safe lookup for a route parameter: anything that is not one of the three kinds is null (the page shows a fallback). */
export function legalDocument(kind: unknown): LegalRecord | null {
  return isLegalKind(kind) ? LEGAL_DOCUMENTS[kind] : null;
}

export type NotEligibleReason = 'invalid-record' | 'invalid-kind' | 'kind-mismatch' | 'not-approved' | 'no-version' | 'no-approval-date' | 'no-text' | 'invalid-text';

/** A real calendar date written YYYY-MM-DD (2030-99-99 and 2031-02-29 are rejected, not just badly shaped strings). */
export function isRealDate(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2000) return false;
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/**
 * The contract for a FUTURE consent gate, FAIL CLOSED: a document may be put in front of a person for agreement only if it is a well-formed
 * record of a valid kind (and the kind the caller expects), the owner approved it, it has a version and a real approval date, and every text entry is a
 * string with at least one non-blank. A draft, an unavailable record, a placeholder or any malformed record is never eligible. Takes untrusted input.
 */
export function consentEligibility(r: unknown, expectedKind?: LegalKind): { eligible: boolean; reasons: NotEligibleReason[] } {
  if (typeof r !== 'object' || r === null || Array.isArray(r)) return { eligible: false, reasons: ['invalid-record'] };
  const rec = r as Record<string, unknown>;
  const reasons: NotEligibleReason[] = [];
  if (rec.kind === undefined ? expectedKind === undefined : !isLegalKind(rec.kind)) reasons.push('invalid-kind');
  else if (rec.kind !== undefined && expectedKind !== undefined && rec.kind !== expectedKind) reasons.push('kind-mismatch');
  if (rec.status !== 'approved') reasons.push('not-approved');
  if (typeof rec.version !== 'string' || rec.version.trim() === '') reasons.push('no-version');
  if (!isRealDate(rec.approvedAt)) reasons.push('no-approval-date');
  const body = rec.body;
  if (!Array.isArray(body) || !body.some((p) => typeof p === 'string' && p.trim() !== '')) reasons.push('no-text');
  if (Array.isArray(body) && body.some((p) => typeof p !== 'string')) reasons.push('invalid-text');
  return { eligible: reasons.length === 0, reasons };
}

/**
 * Short wording for the status, shown on every legal page and link. "Approved" is said ONLY for a record that is eligible by the same rule that
 * decides whether its text is shown; a record that merely says `approved` but lacks a version, date or text reads as a draft that is not approved.
 */
export function legalStatusLabel(r: LegalRecord): string {
  if (consentEligibility(r, r.kind).eligible) return 'Approved';
  return r.status === 'unavailable' ? 'Not available yet' : 'Draft, not approved';
}

/** What an agreement already given means for the document as it stands now. Eligibility is checked first: an ineligible record never asks for anything. */
export type ConsentState = 'not-eligible' | 'needs-consent' | 'current';
export function consentState(accepted: { kind: string; version: string } | null, r: LegalRecord): ConsentState {
  if (!consentEligibility(r, r.kind).eligible) return 'not-eligible';
  return accepted !== null && accepted.kind === r.kind && accepted.version === r.version ? 'current' : 'needs-consent';
}

/** True only when all three documents are eligible (the precondition for ever showing a consent step). */
export const allConsentEligible = (docs: Readonly<Record<LegalKind, LegalRecord>> = LEGAL_DOCUMENTS): boolean => LEGAL_KINDS.every((k) => consentEligibility(docs[k], k).eligible);

export type LegalPageModel = {
  title: string;
  tone: 'warning' | 'success';
  statusTitle: string;
  statusMessage: string;
  /** Plain-text paragraphs to show as the document itself: only ever the record's own text, and only once the owner approved it. */
  paragraphs: string[];
  /** What is still missing; shown for every record that is not approved. */
  missing: string[];
};

/**
 * What a legal page shows. The status is ALWAYS stated; the body is shown as the document only for an approved record with a version, so
 * placeholder or draft text can never be presented as approved terms.
 */
export function legalPageModel(r: LegalRecord): LegalPageModel {
  const ok = consentEligibility(r, r.kind).eligible;
  if (ok) {
    return { title: r.title, tone: 'success', statusTitle: legalStatusLabel(r), statusMessage: `Version ${r.version}, approved ${r.approvedAt}.`, paragraphs: r.body, missing: [] };
  }
  const message =
    r.status !== 'unavailable'
      ? 'This is a draft and has not been approved. It is not an agreement and does not apply to you.'
      : 'The approved text for this page has not been provided yet. Nothing here is a legal document, and nothing here asks you to agree to anything.';
  return { title: r.title, tone: 'warning', statusTitle: legalStatusLabel(r), statusMessage: message, paragraphs: [], missing: r.missing };
}

/** One status for the whole set, from the same rule as each page: used by the index and Settings so they never disagree with the pages. */
export function legalSummary(docs: Readonly<Record<LegalKind, LegalRecord>> = LEGAL_DOCUMENTS): { allUnavailable: boolean; title: string; message: string } {
  const eligible = LEGAL_KINDS.filter((k) => consentEligibility(docs[k], k).eligible).length;
  if (eligible === 0) {
    return { allUnavailable: true, title: 'Not available yet', message: 'The approved text for these pages has not been provided. Nothing here is a legal document, and nothing here asks you to agree to anything.' };
  }
  return { allUnavailable: false, title: eligible === LEGAL_KINDS.length ? 'Available to read' : 'Some pages are not available yet', message: 'Each page below states its own status. Reading a page asks you to agree to nothing.' };
}
