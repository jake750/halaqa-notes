import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { ArrowLeft, ArrowRight, Link2, Plus } from '../../ui/icons';
import { useAllNotes, useDecks, useGroupInfo, useGroupRefs, useMembers, useNotes, useNow, usePresence, useProfile, useQueue, type NoteSummary } from '../../data/hooks';
import { useNextUp } from '../../features/useNextUp';
import { useT } from '../../lib/i18n';
import { usePageTitle } from '../../lib/usePageTitle';
import { firstName } from '../../lib/format';
import { NewGroupSheet, JoinGroupSheet } from '../../features/GroupSheets';
import { AvatarStack } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { GroupTile } from '../../ui/GroupTile';
import { NoteRow } from '../../ui/NoteRow';
import { PressableScale } from '../../ui/Pressable';
import { Screen, TAB_BAR_SPACE } from '../../ui/Screen';
import { Section } from '../../ui/Section';
import { SyncPill } from '../../ui/SyncPill';
import { T } from '../../ui/Text';
import { RoundButton } from '../../ui/TopBar';
import { MAX_STAGGER, radius, space, STAGGER_MS } from '../../ui/theme';
import { useTheme } from '../../ui/ThemeProvider';

import type { GroupRef } from '@halaqa/core';

const RECENT = 6;
const enter = (i: number) => FadeInDown.springify().damping(18).delay(Math.min(i, MAX_STAGGER) * STAGGER_MS);

export default function Home() {
  const t = useT();
  usePageTitle();
  const { c, rtl } = useTheme();
  const profile = useProfile();
  const groups = useGroupRefs();
  const notes = useAllNotes();
  const { queue } = useQueue();
  const nextUp = useNextUp();
  const [sheet, setSheet] = useState<'new' | 'join' | null>(null);
  const hour = new Date(useNow()).getHours();
  const greeting = hour >= 5 && hour < 12 ? t.greetingMorning : hour >= 12 && hour < 18 ? t.greetingAfternoon : t.greetingEvening;
  const due = queue.length;

  return (
    <Screen bottomInset={TAB_BAR_SPACE}>
      <View style={styles.header}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="caption" tone="muted">
            {greeting}
          </T>
          <T variant="display" numberOfLines={1} accessibilityRole="header">
            {firstName(profile.name)}
          </T>
        </View>
        <SyncPill />
      </View>

      <Animated.View entering={enter(0)}>
        <PressableScale
          scaleTo={0.98}
          onPress={() => (due ? router.push('/session') : router.navigate('/review'))}
          accessibilityLabel={`${t.dueToday(due)}. ${due ? t.startReview : nextUp}`}
          style={[styles.today, { backgroundColor: due ? c.accent : c.surface, borderColor: c.border }]}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <T variant="title" style={{ color: due ? c.accentText : c.text }}>
              {t.dueToday(due)}
            </T>
            <T variant="caption" style={{ color: due ? c.accentText : c.muted, opacity: due ? 0.88 : 1, marginTop: 4 }}>
              {due ? t.dueTodaySub(due) : nextUp}
            </T>
          </View>
          {due ? (
            <View style={[styles.go, { backgroundColor: c.accentText }]}>
              {rtl ? <ArrowLeft size={20} color={c.accent} /> : <ArrowRight size={20} color={c.accent} />}
            </View>
          ) : null}
        </PressableScale>
      </Animated.View>

      <Section
        title={t.yourGroups}
        action={
          groups.length > 0 ? (
            <View style={styles.actions}>
              <RoundButton label={t.joinGroup} onPress={() => setSheet('join')} icon={<Link2 size={18} color={c.text} />} />
              <RoundButton label={t.newGroup} onPress={() => setSheet('new')} icon={<Plus size={19} color={c.text} />} />
            </View>
          ) : null
        }
      >
        {groups.length === 0 ? (
          <EmptyState title={t.noGroups} body={t.noGroupsSub}>
            <Button label={t.newGroup} onPress={() => setSheet('new')} icon={<Plus size={18} color={c.accentText} />} />
            <Button label={t.joinGroup} kind="secondary" onPress={() => setSheet('join')} icon={<Link2 size={17} color={c.text} />} />
          </EmptyState>
        ) : (
          <View style={styles.list}>
            {groups.map((g, i) => (
              <Animated.View key={g.id} entering={enter(i + 1)}>
                <GroupCard group={g} />
              </Animated.View>
            ))}
          </View>
        )}
      </Section>

      {notes.length > 0 ? (
        <Section title={t.recentNotes}>
          <View style={styles.list}>
            {notes.slice(0, RECENT).map((n, i) => (
              <Animated.View key={`${n.groupId}/${n.id}`} entering={enter(i + groups.length + 1)}>
                <RecentNote note={n} showGroup={groups.length > 1} />
              </Animated.View>
            ))}
          </View>
        </Section>
      ) : null}

      <NewGroupSheet open={sheet === 'new'} onClose={() => setSheet(null)} />
      <JoinGroupSheet open={sheet === 'join'} onClose={() => setSheet(null)} />
    </Screen>
  );
}

/** A note with the faces of whoever is in it right now, like in its group. */
function RecentNote({ note, showGroup }: { note: NoteSummary; showGroup: boolean }) {
  const here = usePresence(note.groupId);
  return <NoteRow note={note} showGroup={showGroup} here={here.filter((h) => h.noteId === note.id)} />;
}

function GroupCard({ group }: { group: GroupRef }) {
  const t = useT();
  const { c } = useTheme();
  const info = useGroupInfo(group.id);
  const notes = useNotes(group.id).length;
  // Decks leave out the cards of trashed notes, so "no notes" never comes with "4 cards".
  const cards = useDecks().find((d) => d.groupId === group.id)?.cards.length ?? 0;
  const members = useMembers(group.id).length;
  const here = usePresence(group.id);
  const name = info?.name || group.name;
  const detail = info?.loaded ? `${t.notesCount(notes)} · ${t.cardsCount(cards)} · ${t.members(Math.max(1, members))}` : info ? t.joining : t.groupOpening;
  return (
    <PressableScale
      scaleTo={0.98}
      accessibilityLabel={[name, detail.replaceAll(' · ', ', '), here.length > 0 ? t.hereNow(here.map((h) => h.user.name).join(', ')) : ''].filter(Boolean).join('. ')}
      onPress={() => router.push({ pathname: '/group/[groupId]', params: { groupId: group.id } })}
      style={[styles.group, { backgroundColor: c.surface, borderColor: c.border }]}
    >
      <GroupTile id={group.id} name={name} emoji={info?.emoji} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T variant="callout" weight={600} numberOfLines={1}>
          {name}
        </T>
        <T variant="caption" tone="muted" numberOfLines={1}>
          {detail}
        </T>
      </View>
      {here.length > 0 ? <AvatarStack people={here.map((h) => h.user)} size={24} max={3} /> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: space.xl, gap: space.md },
  today: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    padding: space.xl,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 104,
  },
  go: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: space.sm },
  list: { gap: space.sm },
  group: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    paddingEnd: space.lg,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
