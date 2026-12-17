import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { ArrowRight, Link2, Plus } from 'lucide-react-native';
import { listCards, listMembers, listNotes } from '@halaqa/core';
import { useGroupRefs, useNoteSummaries, useProfile, useQueue, useYSelector } from '../../data/hooks';
import { getStore } from '../../data/store';
import { useT } from '../../lib/i18n';
import { NewGroupSheet, JoinGroupSheet } from '../../features/GroupSheets';
import { AvatarStack } from '../../ui/Avatar';
import { GroupTile } from '../../ui/GroupTile';
import { NoteRow } from '../../ui/NoteRow';
import { PressableScale } from '../../ui/Pressable';
import { Screen, TAB_BAR_SPACE } from '../../ui/Screen';
import { Section } from '../../ui/Section';
import { SyncPill } from '../../ui/SyncPill';
import { T } from '../../ui/Text';
import { radius, space, STAGGER_MS } from '../../ui/theme';
import { useTheme } from '../../ui/ThemeProvider';
import { usePresence } from '../../data/hooks';
import type { GroupRef } from '@halaqa/core';

const enter = (i: number) => FadeInDown.springify().damping(18).delay(Math.min(i, 8) * STAGGER_MS);

export default function Home() {
  const t = useT();
  const { c, rtl } = useTheme();
  const profile = useProfile();
  const groups = useGroupRefs();
  const notes = useNoteSummaries();
  const { queue } = useQueue();
  const [newOpen, setNewOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t.greetingMorning : hour < 18 ? t.greetingAfternoon : t.greetingEvening;
  const first = profile.name.split(' ')[0];

  return (
    <Screen bottomInset={TAB_BAR_SPACE}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <T variant="caption" tone="muted">
            {greeting}
          </T>
          <T variant="display" numberOfLines={1}>
            {first}
          </T>
        </View>
        <SyncPill />
      </View>

      <Animated.View entering={enter(0)}>
        <PressableScale
          scaleTo={0.98}
          onPress={() => router.push(queue.length ? '/session' : '/review')}
          accessibilityLabel={t.dueToday(queue.length)}
          style={[styles.today, { backgroundColor: queue.length ? c.accent : c.surface, borderColor: c.border }]}
        >
          <View style={{ flex: 1 }}>
            <T variant="title" style={{ color: queue.length ? c.accentText : c.text }}>
              {t.dueToday(queue.length)}
            </T>
            <T variant="caption" style={{ color: queue.length ? c.accentText : c.muted, opacity: queue.length ? 0.85 : 1, marginTop: 4 }}>
              {t.dueTodaySub(queue.length)}
            </T>
          </View>
          {queue.length ? (
            <View style={[styles.go, { backgroundColor: c.accentText }]}>
              <ArrowRight size={20} color={c.accent} style={rtl ? { transform: [{ scaleX: -1 }] } : undefined} />
            </View>
          ) : null}
        </PressableScale>
      </Animated.View>

      <Section
        title={t.yourGroups}
        action={
          <View style={styles.actions}>
            <IconButton label={t.joinGroup} onPress={() => setJoinOpen(true)} icon={<Link2 size={18} color={c.text} />} />
            <IconButton label={t.newGroup} onPress={() => setNewOpen(true)} icon={<Plus size={19} color={c.text} />} />
          </View>
        }
      >
        <View style={styles.list}>
          {groups.map((g, i) => (
            <Animated.View key={g.id} entering={enter(i + 1)}>
              <GroupCard group={g} />
            </Animated.View>
          ))}
        </View>
      </Section>

      {notes.length > 0 ? (
        <Section title={t.recentNotes}>
          <View style={styles.list}>
            {notes.slice(0, 6).map((n, i) => (
              <Animated.View key={`${n.groupId}/${n.id}`} entering={enter(i + groups.length + 1)}>
                <NoteRow note={n} showGroup={groups.length > 1} />
              </Animated.View>
            ))}
          </View>
        </Section>
      ) : null}

      <NewGroupSheet open={newOpen} onClose={() => setNewOpen(false)} />
      <JoinGroupSheet open={joinOpen} onClose={() => setJoinOpen(false)} />
    </Screen>
  );
}

function IconButton({ label, icon, onPress }: { label: string; icon: React.ReactNode; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={label}
      hitSlop={6}
      style={[styles.iconBtn, { backgroundColor: c.surface, borderColor: c.border }]}
    >
      {icon}
    </PressableScale>
  );
}

function GroupCard({ group }: { group: GroupRef }) {
  const t = useT();
  const { c } = useTheme();
  const session = getStore().session(group.id);
  const info = useYSelector(session?.doc, (d) => ({
    name: String(d.getMap('meta').get('name') ?? ''),
    emoji: String(d.getMap('meta').get('emoji') ?? ''),
    notes: listNotes(d).length,
    cards: listCards(d).length,
    members: listMembers(d).length,
  }));
  const here = usePresence(group.id);
  const name = info?.name || group.name;
  return (
    <PressableScale
      scaleTo={0.98}
      accessibilityLabel={name}
      onPress={() => router.push({ pathname: '/group/[groupId]', params: { groupId: group.id } })}
      style={[styles.group, { backgroundColor: c.surface, borderColor: c.border }]}
    >
      <GroupTile id={group.id} name={name} emoji={info?.emoji} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T variant="callout" weight={600} numberOfLines={1}>
          {name}
        </T>
        <T variant="caption" tone="muted" numberOfLines={1}>
          {info ? `${t.notesCount(info.notes)} · ${t.cardsCount(info.cards)} · ${t.members(Math.max(1, info.members))}` : t.joining}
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
  iconBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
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

