import { StyleSheet, View } from 'react-native';
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated';
import { RotateCcw } from '../ui/icons';
import { setNoteTrashed } from '@halaqa/core';
import { useNotes, useSession } from '../data/hooks';
import { relativeTime } from '../lib/format';
import { useT } from '../lib/i18n';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { T } from '../ui/Text';
import { useToast } from '../ui/Toast';
import { radius, space } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';

/** Trashed notes of one group, each one tap from coming back. */
export function TrashSheet({ open, onClose, groupId }: { open: boolean; onClose: () => void; groupId: string }) {
  const t = useT();
  const { c, lang } = useTheme();
  const toast = useToast();
  const session = useSession(groupId);
  const trashed = useNotes(groupId, true);
  return (
    <Sheet open={open} onClose={onClose} title={t.trashTitle} scroll>
      <T tone="muted" style={{ marginBottom: space.md }}>
        {trashed.length === 0 ? t.trashEmpty : t.trashHint}
      </T>
      <View style={{ gap: space.sm }}>
        {trashed.map((n) => (
          <Animated.View
            key={n.id}
            layout={LinearTransition.springify().damping(20)}
            exiting={FadeOut.duration(160)}
            style={[styles.row, { backgroundColor: c.surface, borderColor: c.border }]}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <T variant="callout" weight={600} numberOfLines={1}>
                {n.title || t.untitled}
              </T>
              <T variant="caption" tone="faint">
                {relativeTime(n.updatedAt, lang)}
              </T>
            </View>
            <Button
              label={t.restoreNote}
              kind="secondary"
              icon={<RotateCcw size={16} color={c.text} />}
              onPress={() => {
                if (!session) return;
                setNoteTrashed(session.doc, n.id, false);
                toast(t.restored);
              }}
            />
          </Animated.View>
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    paddingStart: space.lg,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
