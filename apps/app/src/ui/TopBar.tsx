import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft } from 'lucide-react-native';
import { PressableScale } from './Pressable';
import { T } from './Text';
import { space } from './theme';
import { useTheme } from './ThemeProvider';

export function BackButton({ fallback = '/' }: { fallback?: string }) {
  const { c, rtl } = useTheme();
  return (
    <PressableScale
      accessibilityLabel="Back"
      hitSlop={8}
      onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback as never))}
      style={[styles.round, { backgroundColor: c.surface, borderColor: c.border }]}
    >
      <ChevronLeft size={22} color={c.text} style={rtl ? { transform: [{ scaleX: -1 }] } : undefined} />
    </PressableScale>
  );
}

export function RoundButton({ label, icon, onPress, active }: { label: string; icon: ReactNode; onPress: () => void; active?: boolean }) {
  const { c } = useTheme();
  return (
    <PressableScale
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      style={[styles.round, { backgroundColor: active ? c.accentSoft : c.surface, borderColor: c.border }]}
    >
      {icon}
    </PressableScale>
  );
}

export function TopBar({ title, right, padTop = true }: { title?: string; right?: ReactNode; padTop?: boolean }) {
  const insets = useSafeAreaInsets();
  const { c } = useTheme();
  return (
    <View style={[styles.bar, { paddingTop: padTop ? insets.top + space.sm : space.sm, backgroundColor: c.bg }]}>
      <BackButton />
      <View style={styles.titleWrap}>
        {title ? (
          <T variant="callout" weight={600} numberOfLines={1}>
            {title}
          </T>
        ) : null}
      </View>
      <View style={styles.right}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm },
  titleWrap: { flex: 1, minWidth: 0 },
  right: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  round: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
});
