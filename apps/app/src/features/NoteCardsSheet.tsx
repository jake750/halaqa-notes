import { StyleSheet, View } from 'react-native';
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated';
import { Trash2 } from 'lucide-react-native';
import { deleteCard } from '@halaqa/core';
import { useCards } from '../data/hooks';
import { getStore } from '../data/store';
import { useT } from '../lib/i18n';
import { PressableScale } from '../ui/Pressable';
import { Sheet } from '../ui/Sheet';
import { T } from '../ui/Text';
import { radius, space } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';

export function NoteCardsSheet({ open, onClose, groupId, noteId }: { open: boolean; onClose: () => void; groupId: string; noteId: string }) {
  const t = useT();
  const { c } = useTheme();
  const cards = useCards(groupId, noteId);
  return (
    <Sheet open={open} onClose={onClose} title={`${t.cards} · ${cards.length}`} scroll>
      {cards.length === 0 ? (
        <T tone="muted">{t.noCardsInNote}</T>
      ) : (
        <View style={{ gap: space.sm }}>
          {cards.map((card) => (
            <Animated.View key={card.id} layout={LinearTransition.springify().damping(20)} exiting={FadeOut.duration(160)}>
              <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T variant="callout" weight={600}>
                    {card.front}
                  </T>
                  <T variant="caption" tone="muted" style={{ marginTop: 4 }}>
                    {card.back}
                  </T>
                </View>
                <PressableScale
                  accessibilityLabel={t.delete}
                  hitSlop={8}
                  onPress={() => {
                    const s = getStore().session(groupId);
                    if (s) deleteCard(s.doc, card.id);
                  }}
                  style={styles.del}
                >
                  <Trash2 size={17} color={c.faint} />
                </PressableScale>
              </View>
            </Animated.View>
          ))}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  del: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18 },
});
