import { Text as RNText, type TextProps, type TextStyle } from 'react-native';
import { textDirection } from '../lib/format';
import { font, tailRoom, type } from './theme';
import { useTheme } from './ThemeProvider';

type Variant = keyof typeof type;
type Tone = 'text' | 'muted' | 'faint' | 'accent' | 'danger' | 'warn' | 'onAccent';

export interface TProps extends TextProps {
  variant?: Variant;
  tone?: Tone;
  weight?: 400 | 500 | 600 | 700;
  align?: TextStyle['textAlign'];
}

/**
 * Text aligns to the interface direction (not to its own first letter), so a Latin name
 * or a number in the Arabic UI still sits on the right. Its *bidi* direction follows its
 * own first letter, so a truncated Arabic title in the English UI keeps its beginning
 * and puts the ellipsis at its end (and the other way round).
 */
export function T({ variant = 'body', tone = 'text', weight, align, style, ...rest }: TProps) {
  const { c, lang } = useTheme();
  const own = typeof rest.children === 'string' ? textDirection(rest.children) : null;
  const v = type[variant];
  const lines = rest.numberOfLines ?? 0;
  const tail = lines > 0 ? tailRoom(v.size, v.line) : 0;
  // One line gets the room under it without moving what follows. More lines get it between them:
  // under the last one, the top of the hidden next line would show.
  const roomy = lines > 1 && (lang === 'ar' || own === 'rtl');
  const color = {
    text: c.text,
    muted: c.muted,
    faint: c.faint,
    accent: c.accent,
    danger: c.danger,
    warn: c.warn,
    onAccent: c.accentText,
  }[tone];
  return (
    <RNText
      {...rest}
      style={[
        font(weight ?? v.weight, lang === 'ar'),
        { fontSize: v.size, lineHeight: roomy ? v.line + tail * 2 : v.line, letterSpacing: lang === 'ar' ? 0 : v.tracking, color, textAlign: align ?? (lang === 'ar' ? 'right' : 'left'), writingDirection: own ?? 'auto' },
        lines === 1 ? { paddingBottom: tail, marginBottom: -tail } : null,
        style,
      ]}
    />
  );
}
