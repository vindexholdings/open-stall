import { describe, expect, it } from 'vitest';
import { parseSignInOptions, QA_ACCOUNT } from './signInOptions';

describe('sign-in options', () => {
  it('offers nothing optional by default', () => {
    expect(parseSignInOptions({})).toEqual({ google: false, apple: false, qaMock: false });
  });
  it('only the exact value "1" turns a method on (never "true", "0", empty or a typo)', () => {
    for (const v of ['true', 'TRUE', '0', '', ' 1', '1 ', 'yes', 'on']) {
      expect(parseSignInOptions({ EXPO_PUBLIC_GOOGLE_SIGN_IN: v, EXPO_PUBLIC_APPLE_SIGN_IN: v, EXPO_PUBLIC_QA_MOCK: v })).toEqual({ google: false, apple: false, qaMock: false });
    }
    expect(parseSignInOptions({ EXPO_PUBLIC_GOOGLE_SIGN_IN: '1' })).toEqual({ google: true, apple: false, qaMock: false });
    expect(parseSignInOptions({ EXPO_PUBLIC_APPLE_SIGN_IN: '1' })).toEqual({ google: false, apple: true, qaMock: false });
    expect(parseSignInOptions({ EXPO_PUBLIC_QA_MOCK: '1' })).toEqual({ google: false, apple: false, qaMock: true });
  });
  it('the QA account is a clearly synthetic test address', () => {
    expect(QA_ACCOUNT.email).toMatch(/@open-stall\.test$/);
  });
});
