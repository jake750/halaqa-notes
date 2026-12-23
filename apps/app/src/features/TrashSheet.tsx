import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated';
import { RotateCcw, Trash2 } from '../ui/icons';
import { deleteNote, setNoteTrashed, type NoteMeta } from '@halaqa/core';
import { useNotes, useNow, useSession } from '../data/hooks';
import { relativeTime } from '../lib/format';
import { useT } from '../lib/i18n';
import { Button } from '../ui/Button';
import { PressableScale } from '../ui/Pressable';
import { Sheet } from '../ui/Sheet';
import { T } from '../ui/Text';
import { useToast } from '../ui/Toast';
import { radius, space } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';

/** Trashed notes of one group: each one tap from coming back, two from being gone. */
export function TrashSheet({ open, onClose, groupId }: { open: boolean; onClose: () => void; groupId: string }) {
  const t = useT();
  const { c, lang } = useTheme();
  const toast = useToast();
  const session = useSession(groupId);
  const trashed = useNotes(groupId, true);
  const now = useNow();
  const [confirming, setConfirming] = useState<string | null>(null);
  const restore = (n: NoteMeta) => {
    if (!session) return;
    setNoteTrashed(session.doc, n.id, false);
    toast(t.noteRestored);
  };
  const remove = (n: NoteMeta) => {
    if (!session) return;
    setConfirming(null);
    deleteNote(session.doc, n.id);
    toast(t.noteDeleted);
  };
  return (
    <Sheet
      open={open}
      onClose={() => {
        setConfirming(null);
        onClose();
      }}
      title={t.trashTitle}
    >
      <T tone="muted" style={{ marginBottom: space.md }}>
        {trashed.length === 0 ? t.trashEmpty : t.trashHint}
      </T>
      <View style={{ gap: space.sm }}>
        {trashed.map((n) => {
          const title = n.title || t.untitled;
          return (
            <Animated.View
              key={n.id}
              layout={LinearTransition.springify().damping(20)}
              exiting={FadeOut.duration(160)}
              style={[styles.item, { backgroundColor: c.surface, borderColor: c.border }]}
            >
              <View style={styles.row}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T variant="callout" weight={600} numberOfLines={1}>
                    {title}
                  </T>
                  <T variant="caption" tone="faint">
                    {relativeTime(n.updatedAt, lang, now)}
                  </T>
                </View>
                <PressableScale accessibilityLabel={`${t.deleteForever}: ${title}`} hitSlop={6} onPress={() => setConfirming(confirming === n.id ? null : n.id)} style={styles.icon}>
                  <Trash2 size={17} color={c.muted} />
                </PressableScale>
                <Button label={t.restoreNote} accessibilityLabel={`${t.restoreNote}: ${title}`} kind="secondary" icon={<RotateCcw size={16} color={c.text} />} onPress={() => restore(n)} />
              </View>
              {confirming === n.id ? (
                <View style={{ marginTop: space.md }}>
                  <T variant="caption" tone="muted">
                    {t.deleteForeverConfirm(title)}
                  </T>
                  <View style={styles.confirm}>
                    <Button label={t.cancel} kind="secondary" style={{ flex: 1 }} onPress={() => setConfirming(null)} />
                    <Button label={t.deleteForever} kind="danger" style={{ flex: 1 }} onPress={() => remove(n)} />
                  </View>
                </View>
              ) : null}
            </Animated.View>
          );
        })}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  item: { padding: space.md, paddingStart: space.lg, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  confirm: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
