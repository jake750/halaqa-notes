import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Layers, Play } from '../../ui/icons';
import { useGroupInfo, useQueue, useReviewData, type DeckInfo } from '../../data/hooks';
import { useNextUp } from '../../features/useNextUp';
import { useT } from '../../lib/i18n';
import { usePageTitle } from '../../lib/usePageTitle';
import { Button } from '../../ui/Button';
import { GroupTile } from '../../ui/GroupTile';
import { PressableScale } from '../../ui/Pressable';
import { Screen, TAB_BAR_SPACE } from '../../ui/Screen';
import { Section } from '../../ui/Section';
import { T } from '../../ui/Text';
import { MAX_STAGGER, radius, space, STAGGER_MS } from '../../ui/theme';
import { useTheme } from '../../ui/ThemeProvider';

export default function ReviewTab() {
  const t = useT();
  usePageTitle(t.reviewTitle);
  const { c } = useTheme();
  const { queue, decks } = useQueue();
  const { reviews } = useReviewData();
  const nextUp = useNextUp();
  const fresh = queue.filter((q) => !q.state || q.state.reps === 0).length;
  const learning = queue.filter((q) => q.state && q.state.reps > 0 && (q.state.state === 1 || q.state.state === 3)).length;
  const due = queue.length - fresh - learning;
  const dueIn = new Map<string, number>();
  for (const q of queue) dueIn.set(q.groupId, (dueIn.get(q.groupId) ?? 0) + 1);
  const totalCards = decks.reduce((n, d) => n + d.cards.length, 0);

  return (
    <Screen bottomInset={TAB_BAR_SPACE}>
      <T variant="display" style={{ marginBottom: space.xl }} accessibilityRole="header">
        {t.reviewTitle}
      </T>
      <Animated.View entering={FadeInDown.springify().damping(18)} style={[styles.hero, { backgroundColor: c.surface, borderColor: c.border }]}>
        {queue.length ? (
          <>
            {/* The number says it once; the sentence gives the screen reader both in one go. */}
            <View accessible accessibilityLabel={`${t.dueToday(queue.length)}. ${t.dueTodaySub(queue.length)}`} style={{ alignItems: 'center' }}>
              <T variant="display" style={styles.big} tone="accent" align="center">
                {queue.length}
              </T>
              <T variant="callout" tone="muted" align="center">
                {t.readyToday} · {t.dueTodaySub(queue.length)}
              </T>
            </View>
            <View style={styles.breakdown}>
              <Stat label={t.newCard} value={fresh} color={c.info} />
              <Stat label={t.mLearning} value={learning} color={c.warn} />
              <Stat label={t.dueNow} value={due} color={c.accent} />
            </View>
            <Button label={t.startReview} size="lg" style={{ alignSelf: 'stretch', marginTop: space.xl }} icon={<Play size={18} color={c.accentText} />} onPress={() => router.push('/session')} />
          </>
        ) : (
          <>
            <T variant="heading" align="center">
              {totalCards === 0 ? t.reviewEmpty : t.dueToday(0)}
            </T>
            <T tone="muted" align="center" style={{ marginTop: space.sm, maxWidth: 340 }}>
              {totalCards === 0 ? t.reviewEmptySub : nextUp}
            </T>
          </>
        )}
      </Animated.View>

      {totalCards > 0 ? (
        <Section title={t.cards}>
          <View style={{ gap: space.sm }}>
            {decks.map((d, i) =>
              d.cards.length > 0 ? (
                <Animated.View key={d.groupId} entering={FadeInDown.springify().damping(18).delay(Math.min(i + 1, MAX_STAGGER) * STAGGER_MS)}>
                  <Deck deck={d} seen={d.cards.filter((card) => reviews[`${d.groupId}/${card.id}`]).length} due={dueIn.get(d.groupId) ?? 0} />
                </Animated.View>
              ) : null,
            )}
          </View>
        </Section>
      ) : null}
    </Screen>
  );
}

/** One group's cards; opens the group they come from. */
function Deck({ deck: d, seen, due }: { deck: DeckInfo; seen: number; due: number }) {
  const t = useT();
  const { c } = useTheme();
  const emoji = useGroupInfo(d.groupId)?.emoji;
  const detail = seen === d.cards.length ? t.cardsCount(seen) : t.cardsSeen(seen, d.cards.length);
  return (
    <PressableScale
      scaleTo={0.98}
      accessibilityLabel={[d.groupName, detail, due > 0 ? t.cardsDue(due) : ''].filter(Boolean).join('. ')}
      onPress={() => router.push({ pathname: '/group/[groupId]', params: { groupId: d.groupId } })}
      style={[styles.deck, { backgroundColor: c.surface, borderColor: c.border }]}
    >
      <GroupTile id={d.groupId} name={d.groupName} emoji={emoji} size={40} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T variant="callout" weight={600} numberOfLines={1}>
          {d.groupName}
        </T>
        <T variant="caption" tone="muted" numberOfLines={1}>
          {detail}
        </T>
      </View>
      {due > 0 ? (
        <View style={[styles.due, { backgroundColor: c.accentSoft }]}>
          <Layers size={13} color={c.accent} />
          <T variant="caption" tone="accent" weight={600}>
            {due}
          </T>
        </View>
      ) : null}
    </PressableScale>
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
  big: { fontSize: 56, lineHeight: 64 },
  breakdown: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.lg, marginTop: space.lg },
  stat: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  deck: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  due: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, minHeight: 26, borderRadius: 13 },
});
