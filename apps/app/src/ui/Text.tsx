import { Text as RNText, type TextProps, type TextStyle } from 'react-native';
import { textDirection } from '../lib/format';
import { font, type } from './theme';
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
        { fontSize: v.size, lineHeight: v.line, letterSpacing: lang === 'ar' ? 0 : v.tracking, color, textAlign: align ?? (lang === 'ar' ? 'right' : 'left'), writingDirection: own ?? 'auto' },
        style,
      ]}
    />
  );
}
