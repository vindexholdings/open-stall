/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEGAL_DOCUMENTS, LEGAL_KINDS, allConsentEligible, consentEligibility, consentState, isLegalKind, isRealDate, legalDocument, legalPageModel, legalStatusLabel, legalSummary, parseLegalRecords, type LegalKind, type LegalRecord } from './documents';
import parity from './parity.fixtures.json';

// Synthetic APPROVED fixtures, kept in this test only: nothing shipped is approved.
const approved = (kind: LegalRecord['kind'], over: Partial<LegalRecord> = {}): LegalRecord => ({ kind, title: kind, status: 'approved', version: '2030-01-01', approvedAt: '2030-01-01', body: ['Synthetic approved text.'], missing: [], ...over });

describe('shipped legal records', () => {
  it('are exactly the three kinds, all unavailable, none approved, none eligible for consent', () => {
    expect(LEGAL_KINDS).toEqual(['privacy', 'terms', 'guidelines']);
    for (const k of LEGAL_KINDS) {
      const r = LEGAL_DOCUMENTS[k];
      expect(r.kind).toBe(k);
      expect(r.status).toBe('unavailable');
      expect(r.version).toBeNull();
      expect(r.approvedAt).toBeNull();
      expect(r.body).toEqual([]);
      expect(r.missing.length).toBeGreaterThan(0);
      expect(consentEligibility(r).eligible).toBe(false);
      expect(legalStatusLabel(r)).toBe('Not available yet');
    }
    expect(allConsentEligible()).toBe(false);
  });
  it('invent no legal terms or business promises: the placeholder text only says what the owner must supply', () => {
    const text = LEGAL_KINDS.flatMap((k) => LEGAL_DOCUMENTS[k].missing).join(' ');
    expect(text).not.toMatch(/\b(we will|we do not|we never|you agree|governed by|liable|warrant|guarantee|retain(ed)? for \d)/i);
  });
  it('are frozen and read from the one JSON file', () => {
    expect(Object.isFrozen(LEGAL_DOCUMENTS)).toBe(true);
  });
  it('legal source never reads a build/env switch (no public bypass of the owner gate)', () => {
    const dir = new URL('.', import.meta.url).pathname;
    for (const f of readdirSync(dir).filter((n) => /\.(ts|tsx)$/.test(n) && !n.endsWith('.test.ts'))) {
      const src = readFileSync(join(dir, f), 'utf8');
      expect(src, f).not.toMatch(/process\.env|EXPO_PUBLIC|AsyncStorage|localStorage|SecureStore|fetch\(|XMLHttpRequest|dangerouslySetInnerHTML/);
    }
  });
});

describe('legalDocument (route parameter)', () => {
  it('returns the record for a known kind and null for anything else', () => {
    expect(legalDocument('privacy')?.kind).toBe('privacy');
    for (const bad of ['', 'Privacy', 'PRIVACY', 'cookies', '../terms', 'terms/', 'toString', '__proto__', 'constructor', undefined, null, 5, {}, ['terms']]) {
      expect(legalDocument(bad as unknown)).toBeNull();
      expect(isLegalKind(bad)).toBe(false);
    }
  });
});

describe('consentEligibility (future consent gate contract)', () => {
  it('accepts an approved, versioned, dated record with text', () => {
    expect(consentEligibility(approved('terms'))).toEqual({ eligible: true, reasons: [] });
  });
  it.each([
    ['a draft with all else present', approved('terms', { status: 'draft' }), ['not-approved']],
    ['unavailable', approved('terms', { status: 'unavailable' }), ['not-approved']],
    ['no version', approved('terms', { version: null }), ['no-version']],
    ['a blank version', approved('terms', { version: '  ' }), ['no-version']],
    ['no approval date', approved('terms', { approvedAt: null }), ['no-approval-date']],
    ['a malformed approval date', approved('terms', { approvedAt: 'yesterday' }), ['no-approval-date']],
    ['no text', approved('terms', { body: [] }), ['no-text']],
    ['blank text', approved('terms', { body: ['  ', ''] }), ['no-text']],
    ['a shipped placeholder', LEGAL_DOCUMENTS.terms, ['not-approved', 'no-version', 'no-approval-date', 'no-text']],
  ])('rejects %s', (_n, rec, reasons) => {
    const r = consentEligibility(rec);
    expect(r.eligible).toBe(false);
    expect(r.reasons).toEqual(reasons);
  });
  it('allConsentEligible needs all three documents eligible', () => {
    const all = { privacy: approved('privacy'), terms: approved('terms'), guidelines: approved('guidelines') };
    expect(allConsentEligible(all)).toBe(true);
    expect(allConsentEligible({ ...all, guidelines: approved('guidelines', { status: 'draft' }) })).toBe(false);
    expect(allConsentEligible({ ...all, privacy: approved('privacy', { version: null }) })).toBe(false);
  });
});

describe('consentState (what an earlier agreement means)', () => {
  const rec = approved('terms', { version: '2030-01-01' });
  it('is current only for the same kind and exact version', () => {
    expect(consentState({ kind: 'terms', version: '2030-01-01' }, rec)).toBe('current');
  });
  it('needs consent when there is none, or the version or the kind differs', () => {
    expect(consentState(null, rec)).toBe('needs-consent');
    expect(consentState({ kind: 'terms', version: '2029-12-31' }, rec)).toBe('needs-consent');
    expect(consentState({ kind: 'terms', version: '2030-01-01.1' }, rec)).toBe('needs-consent');
    expect(consentState({ kind: 'privacy', version: '2030-01-01' }, rec)).toBe('needs-consent');
  });
  it('never asks for anything for an ineligible record, even when an old agreement exists', () => {
    expect(consentState(null, LEGAL_DOCUMENTS.terms)).toBe('not-eligible');
    expect(consentState({ kind: 'terms', version: '1' }, approved('terms', { status: 'draft', version: '1' }))).toBe('not-eligible');
  });
});

describe('legalPageModel (what a page may show)', () => {
  it('always states the status, never shows body text, and lists what is missing, for unavailable and draft records', () => {
    for (const rec of [LEGAL_DOCUMENTS.privacy, approved('terms', { status: 'draft', body: ['Draft words'], missing: ['Sign-off'] }), approved('guidelines', { status: 'unavailable', body: ['Hidden words'] })]) {
      const m = legalPageModel(rec);
      expect(m.tone).toBe('warning');
      expect(m.statusTitle).toMatch(/not available yet|draft, not approved/i);
      expect(m.paragraphs).toEqual([]);
      expect(JSON.stringify(m)).not.toMatch(/Draft words|Hidden words/);
      expect(m.statusMessage).toMatch(/not (been )?provided|not been approved|not an agreement|nothing here/i);
    }
  });
  it('shows the text as the document only for an eligible approved record, with its version and date', () => {
    const m = legalPageModel(approved('terms'));
    expect(m.tone).toBe('success');
    expect(m.statusTitle).toBe('Approved');
    expect(m.statusMessage).toBe('Version 2030-01-01, approved 2030-01-01.');
    expect(m.paragraphs).toEqual(['Synthetic approved text.']);
  });
  it('an "approved" record that lacks a version, date or text is shown as an unapproved draft (the label cannot overstate it)', () => {
    for (const rec of [approved('terms', { version: null }), approved('terms', { approvedAt: null }), approved('terms', { body: [] })]) {
      const m = legalPageModel(rec);
      expect(m.statusTitle).toBe('Draft, not approved');
      expect(m.paragraphs).toEqual([]);
    }
  });
});

describe('parseLegalRecords', () => {
  const good = { privacy: LEGAL_DOCUMENTS.privacy, terms: LEGAL_DOCUMENTS.terms, guidelines: LEGAL_DOCUMENTS.guidelines };
  it('accepts well-formed records', () => {
    expect(parseLegalRecords(good).terms.status).toBe('unavailable');
  });
  it.each([
    ['not an object', null],
    ['a missing kind', { privacy: good.privacy, terms: good.terms }],
    ['a bad status', { ...good, terms: { ...good.terms, status: 'ok' } }],
    ['a non-string version', { ...good, terms: { ...good.terms, version: 3 } }],
    ['a non-array body', { ...good, terms: { ...good.terms, body: 'text' } }],
    ['an empty title', { ...good, terms: { ...good.terms, title: ' ' } }],
  ])('rejects %s', (_n, input) => {
    expect(() => parseLegalRecords(input)).toThrow();
  });
});

describe('the preparation check and the app rule agree', () => {
  it('scripts/legal-readiness.mjs and consentEligibility give the same answer for the same records', async () => {
    const { legalReadiness } = (await import('../../../../scripts/legal-readiness.mjs')) as { legalReadiness: (r: unknown) => { ready: boolean; documents: { kind: string; ready: boolean; reasons: string[] }[] } };
    const variants: Record<LegalRecord['kind'], LegalRecord>[] = [
      { privacy: LEGAL_DOCUMENTS.privacy, terms: LEGAL_DOCUMENTS.terms, guidelines: LEGAL_DOCUMENTS.guidelines },
      { privacy: approved('privacy'), terms: approved('terms'), guidelines: approved('guidelines') },
      { privacy: approved('privacy'), terms: approved('terms', { status: 'draft' }), guidelines: approved('guidelines', { version: null }) },
      { privacy: approved('privacy', { approvedAt: '30-01-2030' }), terms: approved('terms', { body: [' '] }), guidelines: approved('guidelines') },
    ];
    for (const v of variants) {
      const res = legalReadiness(v);
      expect(res.ready).toBe(allConsentEligible(v));
      for (const d of res.documents) {
        const app = consentEligibility(v[d.kind as LegalRecord['kind']], d.kind as LegalRecord['kind']);
        expect(d.ready).toBe(app.eligible);
        expect(d.reasons).toEqual(app.reasons);
      }
    }
    expect(legalReadiness(null).ready).toBe(false);
  });
});


type Fixture = { name: string; key: LegalKind; record: unknown; eligible: boolean; reasons: string[] };
const fixtures = parity as unknown as Fixture[];

describe('shared parity fixtures (the app rule and the preparation script must agree on every case)', () => {
  it('the app rule gives the expected eligibility and reasons for each fixture', () => {
    for (const f of fixtures) {
      const r = consentEligibility(f.record, f.key);
      expect({ name: f.name, eligible: r.eligible, reasons: r.reasons }).toEqual({ name: f.name, eligible: f.eligible, reasons: f.reasons });
    }
  });
  it('scripts/legal-readiness.mjs gives the same answer for each fixture', async () => {
    const { documentReadiness } = (await import('../../../../scripts/legal-readiness.mjs')) as { documentReadiness: (k: string, r: unknown) => { ready: boolean; reasons: string[] } };
    for (const f of fixtures) {
      const r = documentReadiness(f.key, f.record);
      expect({ name: f.name, ready: r.ready, reasons: r.reasons }).toEqual({ name: f.name, ready: f.eligible, reasons: f.reasons });
    }
  });
  it('covers the cases Work named: impossible calendar dates, mixed non-string text, kind mismatch and malformed raw records', () => {
    const names = fixtures.map((f) => f.name).join('|');
    for (const needle of ['impossible month', 'impossible day', 'non-leap', 'non-string entry mixed', 'kind of another document', 'kind that is not', 'not an object']) expect(names).toContain(needle);
    expect(fixtures.some((f) => f.eligible)).toBe(true);
    expect(fixtures.some((f) => !f.eligible)).toBe(true);
  });
});

describe('isRealDate', () => {
  it('accepts real dates and rejects shaped-but-impossible ones', () => {
    for (const ok of ['2030-01-01', '2032-02-29', '2030-12-31']) expect(isRealDate(ok)).toBe(true);
    for (const bad of ['2030-99-99', '2030-00-10', '2030-13-01', '2030-02-30', '2031-02-29', '2030-04-31', '0000-01-01', '1999-12-31', '2030-1-1', '30-01-2030', ' 2030-01-01', '2030-01-01T00:00:00Z', 20300101, null, undefined]) expect(isRealDate(bad)).toBe(false);
  });
});

describe('fail-closed status, summary and key/kind consistency', () => {
  it('a record that says "approved" but fails the rule never reads Approved, in the label, the page or the summary', () => {
    for (const rec of [approved('terms', { version: null }), approved('terms', { approvedAt: '2030-99-99' }), approved('terms', { body: [] }), approved('terms', { body: ['Real text', 5 as unknown as string] })]) {
      expect(legalStatusLabel(rec)).toBe('Draft, not approved');
      const m = legalPageModel(rec);
      expect(m.statusTitle).toBe('Draft, not approved');
      expect(m.tone).toBe('warning');
      expect(m.paragraphs).toEqual([]);
    }
    expect(legalStatusLabel(approved('terms'))).toBe('Approved');
    expect(legalStatusLabel(approved('terms', { status: 'draft' }))).toBe('Draft, not approved');
    expect(legalStatusLabel(approved('terms', { status: 'unavailable' }))).toBe('Not available yet');
  });
  it('a record whose own kind is wrong is not eligible and not "Approved"', () => {
    const wrong = approved('terms', { kind: 'cookies' as unknown as LegalKind });
    expect(consentEligibility(wrong, 'terms').reasons).toContain('invalid-kind');
    expect(legalStatusLabel(wrong)).not.toBe('Approved');
  });
  it('allConsentEligible validates that every record sits under its own key', () => {
    const all = { privacy: approved('privacy'), terms: approved('terms'), guidelines: approved('guidelines') };
    expect(allConsentEligible(all)).toBe(true);
    expect(allConsentEligible({ ...all, privacy: approved('terms') })).toBe(false); // a terms record filed under privacy
    expect(allConsentEligible({ ...all, guidelines: approved('guidelines', { approvedAt: '2030-02-30' }) })).toBe(false);
  });
  it('parseLegalRecords rejects a record that names a different kind than its key', () => {
    const good = { privacy: LEGAL_DOCUMENTS.privacy, terms: LEGAL_DOCUMENTS.terms, guidelines: LEGAL_DOCUMENTS.guidelines };
    expect(() => parseLegalRecords({ ...good, terms: { ...good.terms, kind: 'privacy' } })).toThrow();
    expect(() => parseLegalRecords({ ...good, terms: { ...good.terms, kind: 'cookies' } })).toThrow();
    const noKind = { ...good.terms } as Record<string, unknown>;
    delete noKind.kind;
    expect(parseLegalRecords({ ...good, terms: noKind }).terms.kind).toBe('terms');
  });
  it('the shared summary (index and Settings) follows the same rule as each page', () => {
    expect(legalSummary()).toMatchObject({ allUnavailable: true, title: 'Not available yet' });
    const all = { privacy: approved('privacy'), terms: approved('terms'), guidelines: approved('guidelines') };
    expect(legalSummary(all)).toMatchObject({ allUnavailable: false, title: 'Available to read' });
    expect(legalSummary({ ...all, terms: approved('terms', { approvedAt: '2030-99-99' }) })).toMatchObject({ allUnavailable: false, title: 'Some pages are not available yet' });
    expect(legalSummary({ ...all, terms: approved('terms', { status: 'draft' }), privacy: approved('privacy', { body: [] }), guidelines: approved('guidelines', { version: '' }) })).toMatchObject({ allUnavailable: true });
  });
});
