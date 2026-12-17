import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Layers, Play } from 'lucide-react-native';
import { useQueue, useReviewData } from '../../data/hooks';
import { useT } from '../../lib/i18n';
import { Button } from '../../ui/Button';
import { GroupTile } from '../../ui/GroupTile';
import { Screen, TAB_BAR_SPACE } from '../../ui/Screen';
import { Section } from '../../ui/Section';
import { T } from '../../ui/Text';
import { radius, space, STAGGER_MS } from '../../ui/theme';
import { useTheme } from '../../ui/ThemeProvider';

export default function ReviewTab() {
  const t = useT();
  const { c } = useTheme();
  const { queue, decks } = useQueue();
  const { reviews } = useReviewData();
  const fresh = queue.filter((q) => !q.state || q.state.reps === 0).length;
  const learning = queue.filter((q) => q.state && (q.state.state === 1 || q.state.state === 3)).length;
  const due = queue.length - fresh - learning;
  const totalCards = decks.reduce((n, d) => n + d.cards.length, 0);

  return (
    <Screen bottomInset={TAB_BAR_SPACE}>
      <T variant="display" style={{ marginBottom: space.xl }} accessibilityRole="header">
        {t.reviewTitle}
      </T>
      <Animated.View entering={FadeInDown.springify().damping(18)} style={[styles.hero, { backgroundColor: c.surface, borderColor: c.border }]}>
        <T variant="display" style={{ fontSize: 56, lineHeight: 62 }} tone={queue.length ? 'accent' : 'faint'}>
          {queue.length}
        </T>
        <T variant="callout" tone="muted">
          {queue.length ? t.dueToday(queue.length) : t.reviewEmpty}
        </T>
        <View style={styles.breakdown}>
          <Stat label={t.newCard} value={fresh} color="#3E63DD" />
          <Stat label={t.mLearning} value={learning} color={c.warn} />
          <Stat label={t.reviewTitle} value={due} color={c.accent} />
        </View>
        {queue.length ? (
          <Button label={t.startReview} size="lg" style={{ alignSelf: 'stretch', marginTop: space.xl }} icon={<Play size={18} color={c.accentText} />} onPress={() => router.push('/session')} />
        ) : (
          <T tone="muted" align="center" style={{ marginTop: space.lg, maxWidth: 340 }}>
            {totalCards === 0 ? t.reviewEmptySub : t.dueTodaySub(0)}
          </T>
        )}
      </Animated.View>

      {decks.length > 0 ? (
        <Section title={t.cards}>
          <View style={{ gap: space.sm }}>
            {decks.map((d, i) => {
              const dueHere = queue.filter((q) => q.groupId === d.groupId).length;
              const seen = d.cards.filter((card) => reviews[`${d.groupId}/${card.id}`]).length;
              return (
                <Animated.View key={d.groupId} entering={FadeInDown.springify().damping(18).delay((i + 1) * STAGGER_MS)}>
                  <View style={[styles.deck, { backgroundColor: c.surface, borderColor: c.border }]}>
                    <GroupTile id={d.groupId} name={d.groupName} size={40} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T variant="callout" weight={600} numberOfLines={1}>
                        {d.groupName}
                      </T>
                      <T variant="caption" tone="muted">
                        {t.cardsCount(d.cards.length)} · {seen}/{d.cards.length}
                      </T>
                    </View>
                    {dueHere > 0 ? (
                      <View style={[styles.due, { backgroundColor: c.accentSoft }]}>
                        <Layers size={13} color={c.accent} />
                        <T variant="caption" tone="accent" weight={600}>
                          {dueHere}
                        </T>
                      </View>
                    ) : null}
                  </View>
                </Animated.View>
              );
            })}
          </View>
        </Section>
      ) : null}
    </Screen>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <View style={styles.stat}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <T variant="caption" tone="muted">
        {label}
      </T>
      <T variant="caption" weight={600}>
        {value}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', padding: space.xxl, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  breakdown: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.lg, marginTop: space.lg },
  stat: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  deck: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  due: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, height: 26, borderRadius: 13 },
});
