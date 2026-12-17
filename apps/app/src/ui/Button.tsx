import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { PressableScale, type PressProps } from './Pressable';
import { T } from './Text';
import { radius, space } from './theme';
import { useTheme } from './ThemeProvider';

interface Props extends PressProps {
  label: string;
  kind?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: ReactNode;
  loading?: boolean;
  size?: 'md' | 'lg';
}

export function Button({ label, kind = 'primary', icon, loading, size = 'md', style, ...rest }: Props) {
  const { c } = useTheme();
  const bg = { primary: c.accent, secondary: c.surface, ghost: 'transparent', danger: c.dangerSoft }[kind];
  const fg = { primary: c.accentText, secondary: c.text, ghost: c.accent, danger: c.danger }[kind];
  return (
    <PressableScale
      accessibilityLabel={label}
      {...rest}
      style={[
        styles.base,
        { height: size === 'lg' ? 52 : 44, backgroundColor: bg },
        kind === 'secondary' && { borderWidth: StyleSheet.hairlineWidth, borderColor: c.border },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.row}>
          {icon}
          <T variant="callout" weight={600} style={{ color: fg }}>
            {label}
          </T>
        </View>
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: radius.md, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
