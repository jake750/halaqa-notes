import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type ScrollViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space } from './theme';

export const MAX_WIDTH = 760;

/** Scrollable page, centred and capped in width on large screens. `underBar`: a top bar above already left room for the status bar. */
export function Screen({ children, bottomInset = 0, underBar, ...rest }: ScrollViewProps & { children: ReactNode; bottomInset?: number; underBar?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      {...rest}
      contentContainerStyle={[styles.content, { paddingTop: (underBar ? 0 : insets.top) + space.md, paddingBottom: insets.bottom + bottomInset + space.xxxl }]}
    >
      <View style={styles.inner}>{children}</View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.xl, flexGrow: 1 },
  inner: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', flexGrow: 1 },
});

/** Room the floating tab bar takes at the bottom of a tab. */
export const TAB_BAR_SPACE = 92;
