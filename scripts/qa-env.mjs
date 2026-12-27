// The environment the QA app is built with, in one place so the launcher (qa-app.mjs), the browser check and the self-test cannot drift.
// All EXPO_PUBLIC_* values are baked in at bundle time. The optional real-provider sign-in flags are FORCED OFF here whatever the parent
// shell holds: the QA mock has no Google or Apple provider, so a QA build must never offer either (the sign-in screen says they are not
// part of the test). The dedicated mock-provider flag-on path is the separate `e2e-auth` suite, not this launcher.
export function buildQaEnv(parentEnv, base) {
  return {
    ...parentEnv,
    EXPO_PUBLIC_SUPABASE_URL: base,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: 'qa-mock-anon-key',
    EXPO_PUBLIC_MAP_TILE_URL: `${base}/tiles/{z}/{x}/{y}.png`,
    EXPO_PUBLIC_MAP_ATTRIBUTION: 'QA mock tiles',
    EXPO_PUBLIC_MAP_TILE_PLACEHOLDER: '1', // the mock tiles are flat grey squares: the app says so instead of looking like a broken map
    // The QA satellite layer is the same kind of flat synthetic square from the SAME local mock origin (never real imagery); forced here so
    // a parent shell cannot point the QA build at an external imagery source. The app labels these as a QA placeholder.
    EXPO_PUBLIC_MAP_SATELLITE_URL: `${base}/sat/{z}/{x}/{y}.png`,
    EXPO_PUBLIC_MAP_SATELLITE_ATTRIBUTION: 'QA mock satellite imagery',
    EXPO_PUBLIC_MAP_SATELLITE_PLACEHOLDER: '1',
    EXPO_PUBLIC_MAP_SATELLITE_MAX_ZOOM: '18',
    EXPO_PUBLIC_LEAFLET_BASE_URL: `${base}/leaflet`,
    EXPO_PUBLIC_QA_MOCK: '1', // the sign-in screen shows the synthetic QA test account
    EXPO_PUBLIC_GOOGLE_SIGN_IN: '0', // forced off even if the parent shell sets it to 1
    EXPO_PUBLIC_APPLE_SIGN_IN: '0', // forced off even if the parent shell sets it to 1
    EXPO_PUBLIC_FEEDBACK: '0', // forced off even if the parent shell sets it to 1: the QA mock has no feedback functions, so the feedback surfaces must stay hidden in QA
    EXPO_NO_TELEMETRY: '1',
    EXPO_NO_DOTENV: '1', // defence in depth for the CLI; dev bundles still read .env files themselves, hence the launcher's refusal
  };
}
