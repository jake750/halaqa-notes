import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn, ZoomIn, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming, interpolate } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, X } from '../ui/icons';
import { createScheduler, formatInterval, recordReview, type Grade, type QueueItem, type ReviewLogEntry, type ReviewState } from '@halaqa/core';
import { useNote, useQueue, useReviewData } from '../data/hooks';
import { getStore } from '../data/store';
import { useT } from '../lib/i18n';
import { Button } from '../ui/Button';
import { PressableScale } from '../ui/Pressable';
import { T } from '../ui/Text';
import { radius, space, springs } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';

const RELEARN_WINDOW = 20 * 60_000;

export default function Session() {
  const t = useT();
  const { c, rtl } = useTheme();
  const insets = useSafeAreaInsets();
  const { queue: initial } = useQueue();
  const { settings } = useReviewData();
  const scheduler = useMemo(() => createScheduler({ desiredRetention: settings.desiredRetention, fuzz: true }), [settings.desiredRetention]);
  // Freeze the queue when the session starts so cards don't reshuffle under your thumb.
  const [queue, setQueue] = useState<QueueItem[]>(() => initial);
  // Decks can arrive a frame after the screen mounts (docs still loading): take the
  // queue the first time it has cards, then keep it fixed.
  const [frozen, setFrozen] = useState(initial.length > 0);
  if (!frozen && initial.length > 0) {
    setFrozen(true);
    setQueue(initial);
  }
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  /** Cards finished for this session (not coming back for relearning). */
  const [graduated, setGraduated] = useState<ReadonlySet<string>>(() => new Set());
  const flip = useSharedValue(0);
  const enter = useSharedValue(1);

  const item = queue[index];
  const total = queue.length;
  const finished = !item;

  // What each button does, computed once when the answer is revealed. The labels show these
  // intervals and grading records the same outcome, so fuzz can't make them disagree.
  const [outcomes, setOutcomes] = useState<{ at: number; byGrade: Record<Grade, { state: ReviewState; log: ReviewLogEntry }> } | null>(null);

  const note = useNote(item?.groupId, item?.card.noteId);
  const noteTitle = note?.title ?? '';

  const show = useCallback(() => {
    if (shown || !item) return;
    const now = Date.now();
    setOutcomes({ at: now, byGrade: scheduler.outcomes(item.state ?? scheduler.newState(now), now, item.key) });
    setShown(true);
    flip.set(withSpring(1, springs.soft));
  }, [shown, item, flip, scheduler]);

  const grade = useCallback(
    (g: Grade) => {
      if (!item || !shown || !outcomes) return;
      const now = Date.now();
      const { state, log } = outcomes.byGrade[g];
      recordReview(getStore().personal, item.key, state, { ...log, at: now });
      if (Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => {});
      if (state.dueAt - outcomes.at < RELEARN_WINDOW) setQueue((q) => [...q, { ...item, state }]);
      else setGraduated((prev) => new Set(prev).add(item.key));
      setDone((n) => n + 1);
      setShown(false);
      setOutcomes(null);
      flip.set(0);
      enter.set(withSequence(withTiming(0, { duration: 1 }), withSpring(1, springs.bounce)));
      setIndex((i) => i + 1);
    },
    [item, shown, outcomes, flip, enter],
  );

  // Keyboard on the web: Space shows the answer, 1-4 grade it, Esc leaves.
  // Shortcuts with modifiers (Ctrl+1 switches tabs) and typing in fields are left alone.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (e.key === 'Escape') router.back();
      else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        show();
      } else if (['1', '2', '3', '4'].includes(e.key)) grade(Number(e.key) as Grade);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [show, grade]);

  const frontStyle = useAnimatedStyle(() => ({
    opacity: interpolate(flip.value, [0, 0.5, 0.51, 1], [1, 1, 0, 0]),
    transform: [{ perspective: 1200 }, { rotateY: `${flip.value * 180}deg` }],
  }));
  const backStyle = useAnimatedStyle(() => ({
    opacity: interpolate(flip.value, [0, 0.49, 0.5, 1], [0, 0, 1, 1]),
    transform: [{ perspective: 1200 }, { rotateY: `${flip.value * 180 - 180}deg` }],
  }));
  const cardIn = useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: [{ translateY: (1 - enter.value) * 30 }, { scale: 0.94 + 0.06 * enter.value }],
  }));

  // Progress counts cards, not reviews: a card sent back for relearning isn't done yet,
  // so the bar only ever moves forward.
  const cardCount = useMemo(() => new Set(queue.map((q) => q.key)).size, [queue]);
  const progress = finished || cardCount === 0 ? 1 : Math.min(1, graduated.size / cardCount);
  const bar = useSharedValue(progress);
  useEffect(() => {
    bar.set(withSpring(progress, springs.soft));
  }, [bar, progress]);
  const barStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: bar.value }] }));

  return (
    <View style={[styles.root, { paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.lg }]}>
      <View style={styles.top}>
        <PressableScale accessibilityLabel={t.cancel} onPress={() => router.back()} style={[styles.close, { backgroundColor: c.surface, borderColor: c.border }]}>
          <X size={20} color={c.text} />
        </PressableScale>
        <View style={[styles.track, { backgroundColor: c.sunken }]}>
          <Animated.View style={[styles.fill, { backgroundColor: c.accent, transformOrigin: rtl ? 'right' : 'left' }, barStyle]} />
        </View>
        <T variant="caption" tone="muted" style={{ minWidth: 48, textAlign: 'right' }}>
          {finished ? '' : t.left(total - index)}
        </T>
      </View>

      {finished ? (
        <View style={styles.doneWrap}>
          <Animated.View entering={ZoomIn.springify().damping(10)} style={[styles.doneIcon, { backgroundColor: c.accentSoft }]}>
            <Check size={44} color={c.accent} strokeWidth={2.6} />
          </Animated.View>
          <Animated.View entering={FadeIn.delay(120)}>
            <T variant="title" align="center">
              {done > 0 ? t.reviewDone : t.reviewEmpty}
            </T>
            <T tone="muted" align="center" style={{ marginTop: space.sm }}>
              {done > 0 ? t.reviewDoneSub(done) : t.reviewEmptySub}
            </T>
          </Animated.View>
          <Button label={t.done} size="lg" style={{ alignSelf: 'stretch', marginTop: space.xxl }} onPress={() => router.back()} />
        </View>
      ) : (
        <>
          <Animated.View style={[styles.cardArea, cardIn]}>
            <PressableScale scaleTo={0.99} onPress={show} accessibilityLabel={shown ? item.card.back : t.showAnswer} style={{ flex: 1 }}>
              <Animated.View style={[styles.face, { backgroundColor: c.surface, borderColor: c.border }, frontStyle]}>
                <Meta noteTitle={noteTitle} isNew={!item.state || item.state.reps === 0} />
                <View style={styles.center}>
                  <T variant="title" align="center">
                    {item.card.front}
                  </T>
                </View>
                <T variant="caption" tone="faint" align="center">
                  {t.showAnswer}
                </T>
              </Animated.View>
              <Animated.View style={[styles.face, { backgroundColor: c.surface, borderColor: c.accent }, backStyle]}>
                <Meta noteTitle={noteTitle} isNew={false} />
                <View style={styles.center}>
                  <T variant="callout" tone="muted" align="center">
                    {item.card.front}
                  </T>
                  <View style={[styles.rule, { backgroundColor: c.border }]} />
                  <T variant="title" align="center" tone="accent">
                    {item.card.back}
                  </T>
                  {item.card.quote ? (
                    <T variant="caption" tone="muted" align="center" style={{ marginTop: space.lg, fontStyle: 'italic' }}>
                      “{item.card.quote}”
                    </T>
                  ) : null}
                </View>
              </Animated.View>
            </PressableScale>
          </Animated.View>

          <View style={styles.actions}>
            {shown && outcomes ? (
              <Animated.View entering={FadeIn.duration(160)} style={styles.grades}>
                {([1, 2, 3, 4] as Grade[]).map((g) => (
                  <GradeButton
                    key={g}
                    grade={g}
                    label={[t.again, t.hard, t.good, t.easy][g - 1]!}
                    interval={formatInterval(outcomes.byGrade[g].state.dueAt - outcomes.at)}
                    onPress={() => grade(g)}
                  />
                ))}
              </Animated.View>
            ) : (
              <Button label={t.showAnswer} size="lg" onPress={show} style={{ alignSelf: 'stretch' }} />
            )}
          </View>
        </>
      )}
    </View>
  );
}

function Meta({ noteTitle, isNew }: { noteTitle: string; isNew: boolean }) {
  const t = useT();
  const { c } = useTheme();
  return (
    <View style={styles.meta}>
      <T variant="caption" tone="faint" numberOfLines={1} style={{ flex: 1 }}>
        {noteTitle ? `${t.fromNote} ${noteTitle}` : ''}
      </T>
      {isNew ? (
        <View style={[styles.newTag, { backgroundColor: c.accentSoft }]}>
          <T variant="micro" tone="accent">
            {t.newCard}
          </T>
        </View>
      ) : null}
    </View>
  );
}

function GradeButton({ grade, label, interval, onPress }: { grade: Grade; label: string; interval: string; onPress: () => void }) {
  const { c } = useTheme();
  const tone = grade === 1 ? c.danger : grade === 2 ? c.warn : grade === 3 ? c.accent : c.info;
  return (
    <PressableScale accessibilityLabel={`${label}, ${interval}`} onPress={onPress} style={[styles.grade, { backgroundColor: c.surface, borderColor: c.border }]}>
      <T variant="caption" weight={600} style={{ color: tone }}>
        {label}
      </T>
      <T variant="micro" tone="muted" style={{ marginTop: 2 }}>
        {interval}
      </T>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: space.xl, width: '100%', maxWidth: 640, alignSelf: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  close: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  track: { flex: 1, height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', width: '100%', borderRadius: 3 },
  cardArea: { flex: 1, marginVertical: space.xl, maxHeight: 520 },
  face: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: space.xl,
    backfaceVisibility: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: space.lg },
  rule: { height: 1, alignSelf: 'stretch', marginVertical: space.lg },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 22 },
  newTag: { paddingHorizontal: 8, height: 20, borderRadius: 10, justifyContent: 'center' },
  actions: { minHeight: 64, justifyContent: 'flex-end' },
  grades: { flexDirection: 'row', gap: space.sm },
  grade: { flex: 1, height: 64, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  doneWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.lg },
  doneIcon: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center', marginBottom: space.xl },
});
