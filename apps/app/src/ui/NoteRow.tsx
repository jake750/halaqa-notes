import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Layers } from './icons';
import { useNow, type NoteSummary } from '../data/hooks';
import type { PresenceEntry } from '../data/store';
import { useT } from '../lib/i18n';
import { relativeTime } from '../lib/format';
import { AvatarStack } from './Avatar';
import { PressableScale } from './Pressable';
import { T } from './Text';
import { radius, space } from './theme';
import { useTheme } from './ThemeProvider';

/** `excerpt` replaces the preview, e.g. with the place where a search matched. */
export function NoteRow({ note, showGroup, here = [], excerpt }: { note: NoteSummary; showGroup?: boolean; here?: PresenceEntry[]; excerpt?: string }) {
  const { c, lang } = useTheme();
  const t = useT();
  const now = useNow();
  const title = note.title || t.untitled;
  const when = relativeTime(note.updatedAt, lang, now);
  const preview = excerpt || note.preview;
  // One sentence for screen readers: without it the row is announced by its title only.
  const spoken = [title, showGroup ? note.groupName : '', when, note.cardCount > 0 ? t.cardsCount(note.cardCount) : '', here.length > 0 ? t.hereNow(here.map((h) => h.user.name).join(', ')) : '']
    .filter(Boolean)
    .join('. ');
  return (
    <PressableScale
      scaleTo={0.98}
      accessibilityLabel={spoken}
      onPress={() => router.push({ pathname: '/note/[groupId]/[noteId]', params: { groupId: note.groupId, noteId: note.id } })}
      style={[styles.row, { backgroundColor: c.surface, borderColor: c.border }]}
    >
      <View style={styles.top}>
        <T variant="callout" weight={600} numberOfLines={1} tone={note.title ? 'text' : 'muted'} style={{ flex: 1 }}>
          {title}
        </T>
        {here.length > 0 ? <AvatarStack people={here.map((h) => h.user)} size={20} max={3} /> : null}
      </View>
      {preview ? (
        <T variant="caption" tone="muted" numberOfLines={2} style={{ marginTop: 4 }}>
          {preview}
        </T>
      ) : null}
      <View style={styles.meta}>
        <T variant="caption" tone="faint" numberOfLines={1} style={{ flexShrink: 1 }}>
          {showGroup ? `${note.groupName} · ` : ''}
          {when}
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
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, minHeight: 20, borderRadius: 10 },
});
