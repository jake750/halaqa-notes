import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated';
import { Pencil, Trash2 } from '../ui/icons';
import { cardsMap, deleteCard, type Card } from '@halaqa/core';
import { useCards, useSession } from '../data/hooks';
import { useT } from '../lib/i18n';
import { PressableScale } from '../ui/Pressable';
import { Sheet } from '../ui/Sheet';
import { T } from '../ui/Text';
import { useToast } from '../ui/Toast';
import { radius, space } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';
import { CardSheet } from './CardSheet';

/** The cards made from one note. Cards are shared with the group, so deleting one offers Undo. */
export function NoteCardsSheet({ open, onClose, groupId, noteId }: { open: boolean; onClose: () => void; groupId: string; noteId: string }) {
  const t = useT();
  const { c } = useTheme();
  const toast = useToast();
  const session = useSession(groupId);
  const cards = useCards(groupId, noteId);
  const [editing, setEditing] = useState<Card | null>(null);

  const remove = (card: Card) => {
    if (!session) return;
    const doc = session.doc;
    deleteCard(doc, card.id);
    // Same id and content come back, so everyone's review history for it still applies.
    toast(t.cardDeleted, { action: { label: t.undo, onPress: () => cardsMap(doc).set(card.id, card) } });
  };

  return (
    <>
      <Sheet open={open} onClose={onClose} title={`${t.cards} · ${cards.length}`} scroll>
        {cards.length === 0 ? (
          <T tone="muted">{t.noCardsInNote}</T>
        ) : (
          <View style={{ gap: space.sm }}>
            {cards.map((card) => (
              <Animated.View key={card.id} layout={LinearTransition.springify().damping(20)} exiting={FadeOut.duration(160)}>
                <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
                  <PressableScale scaleTo={0.98} accessibilityLabel={`${t.editCard}: ${card.front}`} onPress={() => setEditing(card)} style={{ flex: 1, minWidth: 0 }}>
                    <T variant="callout" weight={600}>
                      {card.front}
                    </T>
                    <T variant="caption" tone="muted" style={{ marginTop: 4 }}>
                      {card.back}
                    </T>
                  </PressableScale>
                  <PressableScale accessibilityLabel={t.editCard} hitSlop={6} onPress={() => setEditing(card)} style={styles.icon}>
                    <Pencil size={16} color={c.faint} />
                  </PressableScale>
                  <PressableScale accessibilityLabel={t.delete} hitSlop={6} onPress={() => remove(card)} style={styles.icon}>
                    <Trash2 size={17} color={c.faint} />
                  </PressableScale>
                </View>
              </Animated.View>
            ))}
          </View>
        )}
      </Sheet>
      <CardSheet
        open={editing !== null}
        card={editing}
        groupId={groupId}
        noteId={noteId}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          toast(t.cardSaved);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: space.xs, padding: space.md, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  icon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18 },
});
