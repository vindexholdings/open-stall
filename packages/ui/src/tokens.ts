/**
 * Open Stall design tokens (DESIGN_SYSTEM.md).
 * Brand blue #1E90FF and teal #00B3A6 are for fills/accents with dark text or
 * large graphics; the *Strong variants meet WCAG AA (4.5:1) for text and
 * white-on-color buttons. Contrast is enforced by tokens.test.ts.
 */
export const palette = {
  /**
   * Owner-approved palette A (BR-11A, 2026-12-10): deep teal-navy #123D49 (primary), teal #168A8A (accent), pale teal #E5F3F2, cool grey
   * background #F4F6F8, dark slate text #243238. The `brandBlue*` names are kept so existing references keep working; they now carry the
   * deep teal-navy and the teal. A future separate (playful) app swaps THIS object, not the screens.
   */
  brandBlue: '#168A8A',
  brandBlueStrong: '#123D49',
  brandTeal: '#168A8A',
  brandTealStrong: '#0F6B6B',
  paleAccent: '#E5F3F2',
  white: '#FFFFFF',
  neutral50: '#F4F6F8',
  neutral100: '#E8EDF0',
  neutral300: '#C9D2DE',
  neutral600: '#5B6675',
  neutral900: '#243238',
  green700: '#15803D',
  green50: '#ECFDF3',
  amber800: '#92400E',
  amber50: '#FFF7E6',
  red700: '#B91C1C',
  red50: '#FEF2F2',
} as const;

export const colors = {
  background: palette.neutral50,
  surface: palette.white,
  surfaceMuted: palette.neutral100,
  border: palette.neutral300,
  text: palette.neutral900,
  textMuted: palette.neutral600,
  primary: palette.brandBlueStrong,
  primaryStrong: palette.brandBlueStrong,
  onPrimaryStrong: palette.white,
  accent: palette.brandTeal,
  accentStrong: palette.brandTealStrong,
  focus: palette.brandBlueStrong,
  /** Dashboard hero (D1): deep brand blue with white text; `heroMuted` is secondary text, `heroAccent` a bright teal for icons/graphics (>= 3:1). */
  hero: palette.brandBlueStrong,
  onHero: palette.white,
  heroMuted: '#D6EAEA',
  heroAccent: '#7FE7DE',
  /** Semantic status tokens: text color on matching background. */
  status: {
    verified: { fg: palette.green700, bg: palette.green50 },
    unverified: { fg: palette.amber800, bg: palette.amber50 },
    pending: { fg: palette.amber800, bg: palette.amber50 },
    closed: { fg: palette.neutral600, bg: palette.neutral100 },
    danger: { fg: palette.red700, bg: palette.red50 },
  },
} as const;

/**
 * Playful accents (D1): tinted tiles for quick actions and icon badges. Each pair is a strong foreground on a soft tint of
 * the same hue and meets AA for text and icons (tokens.test.ts). Premium base, playful accents: they are never the only
 * carrier of meaning.
 */
export const tiles = {
  blue: { fg: palette.brandBlueStrong, bg: palette.paleAccent },
  teal: { fg: palette.brandTealStrong, bg: palette.paleAccent },
  amber: { fg: palette.amber800, bg: '#FFF1D6' },
  rose: { fg: '#A31A4E', bg: '#FDE8EE' },
} as const;
export type TileTone = keyof typeof tiles;

/** One soft elevation for cards and the hero (works on web and with the new architecture on iOS/Android). */
export const shadows = {
  card: { boxShadow: [{ offsetX: 0, offsetY: 2, blurRadius: 10, color: 'rgba(17, 24, 39, 0.08)' }] },
  hero: { boxShadow: [{ offsetX: 0, offsetY: 6, blurRadius: 18, color: 'rgba(18, 61, 73, 0.28)' }] },
} as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const radii = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

export const typography = {
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 22, fontWeight: '400' },
  label: { fontSize: 14, lineHeight: 18, fontWeight: '600' },
} as const;

/** Minimum touch target (dp); larger than platform minimums for urgent use. */
export const touchTarget = { min: 48, primary: 56 } as const;

/**
 * Responsive layout (R1). Phones use a single column; from `wide` up, discovery shows list and map
 * side by side. `maxContentWidth` keeps line lengths readable on large screens.
 */
export const breakpoints = { wide: 900 } as const;
export const layout = { maxContentWidth: 1120, formMaxWidth: 640, mapMinHeight: 280, mapWideHeight: 560 } as const;
export type LayoutMode = 'narrow' | 'wide';
export function layoutFor(width: number): LayoutMode {
  return width >= breakpoints.wide ? 'wide' : 'narrow';
}

/**
 * Visible keyboard focus: a 3dp outline in the strong brand blue, offset so it never touches the
 * element's own border. Applied to every interactive control (WCAG 2.4.7 / 1.4.11).
 */
export const focusRing = { outlineColor: palette.brandBlueStrong, outlineWidth: 3, outlineOffset: 2, outlineStyle: 'solid' } as const;

/** Tone tokens for banners and notices: text color on matching background, plus an icon name so tone never relies on color alone. */
export const tones = {
  info: { fg: palette.brandBlueStrong, bg: palette.paleAccent, icon: 'info' },
  success: { ...colors.status.verified, icon: 'check' },
  warning: { ...colors.status.unverified, icon: 'alert' },
  danger: { ...colors.status.danger, icon: 'alert' },
} as const;
export type Tone = keyof typeof tones;
