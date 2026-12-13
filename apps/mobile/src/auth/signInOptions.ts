/**
 * Which optional sign-in methods this BUILD offers. Email and password always work. Google and Apple depend on a provider that
 * must be configured by the owner in the hosted auth project (a separate, gated step), so they are OFF unless the build says
 * they are on: a button that cannot work is worse than an honest note. The flags are public build settings (never secrets) and only
 * the exact value "1" turns one on, so a typo or an empty value can never advertise a provider.
 */
export type SignInOptions = {
  google: boolean;
  apple: boolean;
  /** True only in the local QA build (the QA launcher sets it): the sign-in screen then shows the synthetic QA test account. */
  qaMock: boolean;
};

type Env = Record<string, string | undefined>;

export const parseSignInOptions = (env: Env): SignInOptions => ({
  google: env.EXPO_PUBLIC_GOOGLE_SIGN_IN === '1',
  apple: env.EXPO_PUBLIC_APPLE_SIGN_IN === '1',
  qaMock: env.EXPO_PUBLIC_QA_MOCK === '1',
});

/** Expo inlines `process.env.EXPO_PUBLIC_*` only when each name is written out literally, so they are passed one by one. */
export const signInOptions: SignInOptions = parseSignInOptions({
  EXPO_PUBLIC_GOOGLE_SIGN_IN: process.env.EXPO_PUBLIC_GOOGLE_SIGN_IN,
  EXPO_PUBLIC_APPLE_SIGN_IN: process.env.EXPO_PUBLIC_APPLE_SIGN_IN,
  EXPO_PUBLIC_QA_MOCK: process.env.EXPO_PUBLIC_QA_MOCK,
});

/** The synthetic account of the local QA mock server (scripts/qa-mock-server.mjs). It exists nowhere else. */
export const QA_ACCOUNT = { email: 'qa.user@open-stall.test', password: 'correct horse battery' } as const;
