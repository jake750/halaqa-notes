import { createContext, useContext, useLayoutEffect, useMemo, type ReactNode } from 'react';
import { Platform, useColorScheme, View } from 'react-native';
import { setSetting, useSettingsValue } from '../data/settings';
import { useLang, type Lang } from '../lib/i18n';
import { palettes, type Palette } from './theme';

export type ThemeMode = 'system' | 'light' | 'dark';

interface ThemeValue {
  c: Palette;
  mode: ThemeMode;
  lang: Lang;
  rtl: boolean;
  setMode: (mode: ThemeMode, origin?: { x: number; y: number }) => void;
}

const Ctx = createContext<ThemeValue | null>(null);

type ViewTransitionDoc = Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };

/**
 * Theme changes on the web reveal the new palette with a circle growing from the
 * tap point (View Transitions API), with a plain swap where it is unsupported or
 * reduced motion is on. Native swaps in one frame (no flash, no white blink).
 */
function applyWithTransition(apply: () => void, origin?: { x: number; y: number }) {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return apply();
  const doc = document as ViewTransitionDoc;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduce || !origin) return apply();
  const { x, y } = origin;
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const t = doc.startViewTransition(() => {
    apply();
  });
  void t.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 520, easing: 'cubic-bezier(.22,1,.36,1)', pseudoElement: '::view-transition-new(root)' },
    );
  });
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const mode = useSettingsValue<string>('theme', 'system') as ThemeMode;
  const lang = useLang();
  const scheme = mode === 'system' ? (system === 'dark' ? 'dark' : 'light') : mode;
  const c = palettes[scheme];
  const rtl = lang === 'ar';

  useLayoutEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.documentElement.style.colorScheme = scheme;
    document.documentElement.style.backgroundColor = c.bg;
    document.documentElement.style.setProperty('--hq-accent', c.accent);
    document.documentElement.dataset.scheme = scheme;
    document.documentElement.lang = lang;
    document.documentElement.dir = rtl ? 'rtl' : 'ltr';
    // Both of them: index.html has one per system scheme, and the app's own theme may differ from the system's.
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', c.bg));
  }, [scheme, c.bg, c.accent, lang, rtl]);

  const value = useMemo<ThemeValue>(
    () => ({
      c,
      mode,
      lang,
      rtl,
      setMode: (next, origin) => applyWithTransition(() => setSetting('theme', next), origin),
    }),
    [c, mode, lang, rtl],
  );

  return (
    <Ctx.Provider value={value}>
      <View style={{ flex: 1, backgroundColor: c.bg, direction: rtl ? 'rtl' : 'ltr' }}>{children}</View>
    </Ctx.Provider>
  );
}

export function useTheme(): ThemeValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme outside ThemeProvider');
  return v;
}
