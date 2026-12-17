import { StyleSheet, View } from 'react-native';
import { colorFor } from '@halaqa/core';
import { T } from './Text';
import { initials } from './Avatar';

/** Square tile for a group: its emoji, or its initials on a colour derived from its id. */
export function GroupTile({ id, name, emoji, size = 44 }: { id: string; name: string; emoji?: string; size?: number }) {
  const color = colorFor(id);
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: size * 0.32, backgroundColor: `${color}22` }]}>
      <T weight={600} style={{ color, fontSize: size * 0.4, lineHeight: size * 0.5 }}>
        {emoji || initials(name)}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({ tile: { alignItems: 'center', justifyContent: 'center' } });
