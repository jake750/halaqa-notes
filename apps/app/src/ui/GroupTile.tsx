import { StyleSheet, View } from 'react-native';
import { colorFor, readable } from '@halaqa/core';
import { T } from './Text';
import { initials } from './Avatar';
import { useTheme } from './ThemeProvider';

/** Square tile for a group: its emoji, or its initials on a colour derived from its id. */
export function GroupTile({ id, name, emoji, size = 44 }: { id: string; name: string; emoji?: string; size?: number }) {
  const { c } = useTheme();
  const color = colorFor(id);
  return (
    // The group's name is always written next to it, so screen readers skip the tile.
    <View aria-hidden importantForAccessibility="no-hide-descendants" style={[styles.tile, { width: size, height: size, borderRadius: size * 0.32, backgroundColor: `${color}22` }]}>
      <T weight={600} align="center" allowFontScaling={false} style={{ color: readable(color, c.scheme), fontSize: size * 0.4, lineHeight: size * 0.56 }}>
        {emoji || initials(name)}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({ tile: { alignItems: 'center', justifyContent: 'center' } });
