import { StyleSheet, View } from 'react-native';
import Animated, { ZoomIn, ZoomOut } from 'react-native-reanimated';
import { T } from './Text';
import { useTheme } from './ThemeProvider';

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/u).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = [...(parts[0] ?? '')][0] ?? '';
  const second = parts.length > 1 ? ([...(parts[parts.length - 1] ?? '')][0] ?? '') : '';
  return (first + second).toUpperCase();
}

export function Avatar({ name, color, size = 28, ring }: { name: string; color: string; size?: number; ring?: boolean }) {
  const { c } = useTheme();
  return (
    <View
      accessibilityLabel={name}
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: color },
        ring ? { borderWidth: 2, borderColor: c.bg } : null,
      ]}
    >
      <T variant="micro" style={{ color: '#fff', fontSize: size * 0.38, lineHeight: size * 0.5 }} weight={600}>
        {initials(name)}
      </T>
    </View>
  );
}

/** Overlapping faces of the people here right now; springs in and out as they come and go. */
export function AvatarStack({ people, size = 28, max = 4 }: { people: { id: string; name: string; color: string }[]; size?: number; max?: number }) {
  const { c } = useTheme();
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <View style={styles.stack} accessibilityLabel={people.map((p) => p.name).join(', ')}>
      {shown.map((p, i) => (
        <Animated.View key={p.id} entering={ZoomIn.springify().damping(14)} exiting={ZoomOut.duration(160)} style={{ marginStart: i === 0 ? 0 : -size * 0.3 }}>
          <Avatar name={p.name} color={p.color} size={size} ring />
        </Animated.View>
      ))}
      {extra > 0 ? (
        <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: c.sunken, marginStart: -size * 0.3, borderWidth: 2, borderColor: c.bg }]}>
          <T variant="micro" tone="muted">
            +{extra}
          </T>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { alignItems: 'center', justifyContent: 'center' },
  stack: { flexDirection: 'row', alignItems: 'center' },
});
