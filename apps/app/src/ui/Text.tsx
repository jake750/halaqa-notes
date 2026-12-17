import { Text as RNText, type TextProps, type TextStyle } from 'react-native';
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
 * or a number in the Arabic UI still sits on the right; each run keeps its own direction.
 */
export function T({ variant = 'body', tone = 'text', weight, align, style, ...rest }: TProps) {
  const { c, lang } = useTheme();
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
        { fontSize: v.size, lineHeight: v.line, letterSpacing: lang === 'ar' ? 0 : v.tracking, color, textAlign: align ?? (lang === 'ar' ? 'right' : 'left'), writingDirection: 'auto' },
        style,
      ]}
    />
  );
}
