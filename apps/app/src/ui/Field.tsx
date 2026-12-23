import { StyleSheet } from 'react-native';
import { font, radius, space } from './theme';
import { useTheme } from './ThemeProvider';

/** Style for a single-line text field, following the theme and reading direction. */
export function useInputStyle() {
  const { c, lang } = useTheme();
  return [
    styles.input,
    font(400, lang === 'ar'),
    { backgroundColor: c.surface, borderColor: c.border, color: c.text, textAlign: lang === 'ar' ? ('right' as const) : ('left' as const) },
  ];
}

const styles = StyleSheet.create({
  input: { minHeight: 50, paddingVertical: 10, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.lg, fontSize: 16 },
});
