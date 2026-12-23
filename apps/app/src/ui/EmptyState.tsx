import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { T } from './Text';
import { radius, space } from './theme';
import { useTheme } from './ThemeProvider';

/** What a place says when there is nothing in it: what this is, why, and the way on. */
export function EmptyState({ icon, title, body, children }: { icon?: ReactNode; title: string; body?: string; children?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={[styles.box, { borderColor: c.border }]}>
      {icon}
      <T variant="heading" align="center" style={{ marginTop: icon ? space.md : 0 }}>
        {title}
      </T>
      {body ? (
        <T tone="muted" align="center" style={styles.body}>
          {body}
        </T>
      ) : null}
      {children ? <View style={styles.actions}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', padding: space.xxl, borderRadius: radius.xl, borderWidth: 1, borderStyle: 'dashed', marginTop: space.md },
  body: { marginTop: space.sm, maxWidth: 340 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm, marginTop: space.lg },
});
