import { Platform, type TextStyle } from 'react-native';

export interface Palette {
  scheme: 'light' | 'dark';
  bg: string;
  surface: string;
  sunken: string;
  text: string;
  muted: string;
  faint: string;
  border: string;
  accent: string;
  accentText: string;
  accentSoft: string;
  highlight: string;
  danger: string;
  dangerSoft: string;
  warn: string;
  warnSoft: string;
  /** Blue for "new" cards and the Easy grade. */
  info: string;
  overlay: string;
}

/** Warm paper + malachite ink. Dark mode is a soft #121212, never pure black. */
export const palettes: Record<'light' | 'dark', Palette> = {
  light: {
    scheme: 'light',
    bg: '#F7F6F2',
    surface: '#FFFFFF',
    sunken: '#EFEDE7',
    text: '#1D1C1A',
    muted: '#5F5C56',
    // Quieter than muted, and still 4.5:1 on every surface: small print has to be readable.
    faint: '#6E6A63',
    border: '#E4E1D9',
    accent: '#1F6B55',
    accentText: '#FFFFFF',
    accentSoft: '#DCEDE6',
    highlight: '#F7E2A1',
    danger: '#B93A2B',
    dangerSoft: '#F7E1DD',
    warn: '#8A5D0C',
    warnSoft: '#F6EAD0',
    info: '#3E63DD',
    overlay: 'rgba(20, 18, 14, 0.32)',
  },
  dark: {
    scheme: 'dark',
    bg: '#121212',
    surface: '#1C1C1B',
    sunken: '#181817',
    text: '#ECEAE4',
    muted: '#A29E96',
    faint: '#8B877F',
    border: '#2C2B28',
    accent: '#5DBF9B',
    accentText: '#0D2A20',
    accentSoft: '#1C3A2F',
    highlight: '#5C4B1B',
    danger: '#F0846F',
    dangerSoft: '#3A1F1A',
    warn: '#E7B75B',
    warnSoft: '#3A2F17',
    info: '#8DA4EF',
    overlay: 'rgba(0, 0, 0, 0.5)',
  },
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, xxxl: 40 } as const;
export const radius = { sm: 10, md: 14, lg: 20, xl: 26, pill: 999 } as const;

type Weight = 400 | 500 | 600 | 700;
const LATIN: Record<Weight, string> = {
  400: 'IBMPlexSans_400Regular',
  500: 'IBMPlexSans_500Medium',
  600: 'IBMPlexSans_600SemiBold',
  700: 'IBMPlexSans_700Bold',
};
const ARABIC: Record<Weight, string> = {
  400: 'IBMPlexSansArabic_400Regular',
  500: 'IBMPlexSansArabic_500Medium',
  600: 'IBMPlexSansArabic_600SemiBold',
  700: 'IBMPlexSansArabic_700Bold',
};

/**
 * Font for a weight. On the web a CSS stack lets Latin and Arabic glyphs each use
 * their own Plex cut in the same line. Android falls back per glyph on its own,
 * so the Arabic family is used when the UI language is Arabic.
 */
export function font(weight: Weight, arabic = false): TextStyle {
  if (Platform.OS === 'web') {
    return { fontFamily: `${LATIN[weight]}, ${ARABIC[weight]}, system-ui, sans-serif` };
  }
  return { fontFamily: arabic ? ARABIC[weight] : LATIN[weight] };
}

export const type = {
  display: { size: 32, line: 38, weight: 600 as Weight, tracking: -0.6 },
  title: { size: 24, line: 30, weight: 600 as Weight, tracking: -0.3 },
  heading: { size: 18, line: 24, weight: 600 as Weight, tracking: -0.1 },
  body: { size: 16, line: 23, weight: 400 as Weight, tracking: 0 },
  callout: { size: 15, line: 21, weight: 500 as Weight, tracking: 0 },
  caption: { size: 13, line: 18, weight: 500 as Weight, tracking: 0 },
  micro: { size: 11, line: 14, weight: 600 as Weight, tracking: 0.2 },
};

/**
 * How far the tail of an Arabic letter hangs below its line. The dots of a final «ي» sit 0.45 em
 * under the baseline, and text cut to a number of lines is clipped at the line: «الخلوي» became «الخلوى».
 */
export function tailRoom(size: number, line: number): number {
  const lineBottom = 0.275 * size + (line - 1.3 * size) / 2; // Plex: 1.025 em above the baseline, 0.275 below
  return Math.max(0, Math.ceil(0.45 * size - lineBottom));
}

/** Motion tokens (Reanimated springs) — the single source of truth for movement. */
export const springs = {
  bounce: { damping: 14, stiffness: 420, mass: 1 },
  soft: { damping: 22, stiffness: 300, mass: 1 },
  /** Sheets travel far: only a hint of overshoot, or the content bounces past the eye. */
  sheet: { damping: 30, stiffness: 340, mass: 1 },
  press: { damping: 18, stiffness: 600, mass: 0.6 },
} as const;

export const STAGGER_MS = 45;
export const MAX_STAGGER = 8;
