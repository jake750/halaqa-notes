import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Layers } from 'lucide-react-native';
import type { NoteSummary } from '../data/hooks';
import type { PresenceEntry } from '../data/store';
import { useT } from '../lib/i18n';
import { relativeTime } from '../lib/format';
import { AvatarStack } from './Avatar';
import { PressableScale } from './Pressable';
import { T } from './Text';
import { radius, space } from './theme';
import { useTheme } from './ThemeProvider';

export function NoteRow({ note, showGroup, here = [] }: { note: NoteSummary; showGroup?: boolean; here?: PresenceEntry[] }) {
  const { c, lang } = useTheme();
  const t = useT();
  return (
    <PressableScale
      scaleTo={0.98}
      accessibilityLabel={note.title || t.untitled}
      onPress={() => router.push({ pathname: '/note/[groupId]/[noteId]', params: { groupId: note.groupId, noteId: note.id } })}
      style={[styles.row, { backgroundColor: c.surface, borderColor: c.border }]}
    >
      <View style={styles.top}>
        <T variant="callout" weight={600} numberOfLines={1} style={{ flex: 1 }}>
          {note.title || t.untitled}
        </T>
        {here.length > 0 ? <AvatarStack people={here.map((h) => h.user)} size={20} max={3} /> : null}
      </View>
      {note.preview ? (
        <T variant="caption" tone="muted" numberOfLines={2} style={{ marginTop: 4 }}>
          {note.preview}
        </T>
      ) : null}
      <View style={styles.meta}>
        <T variant="caption" tone="faint" numberOfLines={1} style={{ flexShrink: 1 }}>
          {showGroup ? `${note.groupName} · ` : ''}
          {relativeTime(note.updatedAt, lang)}
        </T>
        {note.cardCount > 0 ? (
          <View style={[styles.chip, { backgroundColor: c.sunken }]}>
            <Layers size={12} color={c.muted} />
            <T variant="micro" tone="muted">
              {note.cardCount}
            </T>
          </View>
        ) : null}
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { padding: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.sm, gap: space.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, height: 20, borderRadius: 10 },
});
