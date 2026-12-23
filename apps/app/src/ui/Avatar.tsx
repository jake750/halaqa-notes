import { StyleSheet, View } from 'react-native';
import Animated, { ZoomIn, ZoomOut } from 'react-native-reanimated';
import { inkOn } from '@halaqa/core';
import { textDirection } from '../lib/format';
import { T } from './Text';
import { useTheme } from './ThemeProvider';

/**
 * One or two letters standing for a name. Arabic gets one: two Arabic letters join into
 * something that reads like a word («سا»), and «ال» at the start says nothing about it.
 */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/u).filter(Boolean);
  const word = parts[0];
  if (!word) return '?';
  if (textDirection(name) === 'rtl') return [...(word.length > 3 ? word.replace(/^ال/u, '') : word)][0] ?? '?';
  const first = [...word][0] ?? '';
  const second = parts.length > 1 ? ([...(parts[parts.length - 1] ?? '')][0] ?? '') : '';
  return (first + second).toUpperCase();
}

export function Avatar({ name, color, size = 28, ring }: { name: string; color: string; size?: number; ring?: boolean }) {
  const { c } = useTheme();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={name}
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: color },
        ring ? { borderWidth: 2, borderColor: c.bg } : null,
      ]}
    >
      <T variant="micro" align="center" allowFontScaling={false} style={{ color: inkOn(color), fontSize: size * 0.38, lineHeight: size * 0.52, letterSpacing: 0 }} weight={600}>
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
    <View style={styles.stack} accessible accessibilityRole="image" accessibilityLabel={people.map((p) => p.name).join(', ')}>
      {shown.map((p, i) => (
        <Animated.View key={p.id} entering={ZoomIn.springify().damping(14)} exiting={ZoomOut.duration(160)} style={{ marginStart: i === 0 ? 0 : -size * 0.3 }}>
          <Avatar name={p.name} color={p.color} size={size} ring />
        </Animated.View>
      ))}
      {extra > 0 ? (
        <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: c.sunken, marginStart: -size * 0.3, borderWidth: 2, borderColor: c.bg }]}>
          <T variant="micro" tone="muted" allowFontScaling={false} style={{ fontSize: size * 0.38, lineHeight: size * 0.52 }}>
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
