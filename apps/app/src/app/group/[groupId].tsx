import { useDeferredValue, useMemo, useState } from 'react';
import { FlatList, StyleSheet, TextInput, View, type ListRenderItem } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CloudOff, MoreHorizontal, NotebookPen, Plus, Search, UserPlus, X } from '../../ui/icons';
import { createNote, type Member } from '@halaqa/core';
import { useGroupInfo, useGroupNotes, useGroupRefs, useMembers, usePresence, useProfile, useSession, useSync, type NoteSummary } from '../../data/hooks';
import { BackupsSheet } from '../../features/BackupsSheet';
import { GroupMenu, InviteSheet } from '../../features/GroupMenu';
import { searchNotes } from '../../features/search';
import { TrashSheet } from '../../features/TrashSheet';
import { useT } from '../../lib/i18n';
import { usePageTitle } from '../../lib/usePageTitle';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { GroupTile } from '../../ui/GroupTile';
import { NoteRow } from '../../ui/NoteRow';
import { PressableScale } from '../../ui/Pressable';
import { MAX_WIDTH } from '../../ui/Screen';
import { SyncPill } from '../../ui/SyncPill';
import { T } from '../../ui/Text';
import { RoundButton, TopBar } from '../../ui/TopBar';
import { font, radius, space } from '../../ui/theme';
import { useTheme } from '../../ui/ThemeProvider';

type Row = { note: NoteSummary; excerpt: string };
type SheetName = 'invite' | 'more' | 'trash' | 'backups' | null;

/** Below this many notes the list is quicker to scan than to search. */
const SEARCH_FROM = 5;
const MEMBERS_SHOWN = 12;

export default function GroupScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const t = useT();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const session = useSession(groupId);
  const info = useGroupInfo(groupId);
  const listed = useGroupRefs().some((g) => g.id === groupId);
  usePageTitle(info?.name);
  const notes = useGroupNotes(groupId);
  const members = useMembers(groupId);
  const here = usePresence(groupId);
  const sync = useSync(groupId);
  const profile = useProfile();
  const [query, setQuery] = useState('');
  const [sheet, setSheet] = useState<SheetName>(null);
  // Typing stays instant; the list catches up right after.
  const search = useDeferredValue(query.trim());

  const doc = session?.doc;
  const rows = useMemo<Row[]>(() => (doc ? searchNotes(doc, notes, search) : []), [doc, notes, search]);

  if (!session) {
    return (
      <View style={{ flex: 1 }}>
        <TopBar />
        <View style={[styles.inner, { paddingHorizontal: space.xl }]}>
          <EmptyState title={listed ? t.groupOpening : t.groupGone} body={listed ? t.groupOpeningSub : t.groupGoneSub}>
            <Button label={t.goHome} onPress={() => router.dismissTo('/')} />
          </EmptyState>
        </View>
      </View>
    );
  }
  const name = info?.name || session.ref.name;
  // Nothing of the group has reached this device yet: "no notes" would be a guess.
  const waiting = !info?.loaded;

  const newNote = () => {
    const id = createNote(session.doc, { by: profile.id });
    router.push({ pathname: '/note/[groupId]/[noteId]', params: { groupId: session.id, noteId: id } });
  };
  const renderRow: ListRenderItem<Row> = ({ item }) => (
    <NoteRow note={item.note} excerpt={item.excerpt} here={here.filter((h) => h.noteId === item.note.id)} />
  );

  return (
    <View style={{ flex: 1 }}>
      <TopBar
        right={
          <>
            <SyncPill groupId={groupId} compact />
            <RoundButton label={t.invite} onPress={() => setSheet('invite')} icon={<UserPlus size={18} color={c.text} />} />
            <RoundButton label={t.more} onPress={() => setSheet('more')} icon={<MoreHorizontal size={18} color={c.text} />} />
          </>
        }
      />
      <FlatList
        data={rows}
        keyExtractor={(r) => r.note.id}
        renderItem={renderRow}
        // Row looks depend on who is here too, not only on the row's own data.
        extraData={here}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={12}
        windowSize={7}
        CellRendererComponent={undefined}
        ItemSeparatorComponent={Gap}
        contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: insets.bottom + 120, width: '100%', maxWidth: MAX_WIDTH + space.xl * 2, alignSelf: 'center' }}
        ListHeaderComponent={
          <View>
            <View style={styles.hero}>
              <GroupTile id={session.id} name={name} emoji={info?.emoji} size={56} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <T variant="title" numberOfLines={2} accessibilityRole="header">
                  {name}
                </T>
                <T variant="caption" tone="muted">
                  {waiting ? t.joining : `${t.notesCount(notes.length)} · ${t.members(Math.max(1, members.length))}`}
                </T>
              </View>
            </View>
            <Members members={members} me={profile.id} here={new Set(here.map((h) => h.user.id))} />
            {!waiting && notes.length >= SEARCH_FROM ? <SearchField value={query} onChange={setQuery} /> : null}
          </View>
        }
        ListEmptyComponent={
          waiting ? (
            <EmptyState
              icon={sync.state === 'offline' ? <CloudOff size={28} color={c.muted} /> : undefined}
              title={t.joining}
              body={sync.state === 'offline' ? t.joiningOffline : t.syncConnectingLong}
            />
          ) : search ? (
            <EmptyState icon={<Search size={26} color={c.muted} />} title={t.noResults(search)} body={t.noResultsSub}>
              <Button label={t.clear} kind="secondary" onPress={() => setQuery('')} />
            </EmptyState>
          ) : (
            <EmptyState icon={<NotebookPen size={28} color={c.accent} />} title={t.noNotes} body={t.noNotesSub}>
              <Button label={t.newNote} onPress={newNote} icon={<Plus size={18} color={c.accentText} />} />
              {members.length <= 1 ? <Button label={t.invite} kind="secondary" onPress={() => setSheet('invite')} icon={<UserPlus size={18} color={c.text} />} /> : null}
            </EmptyState>
          )
        }
      />

      {!waiting && notes.length > 0 ? (
        <View pointerEvents="box-none" style={[styles.fabHost, { bottom: insets.bottom + space.xl }]}>
          <PressableScale onPress={newNote} accessibilityLabel={t.newNote} style={[styles.fab, { backgroundColor: c.accent }]}>
            <Plus size={20} color={c.accentText} />
            <T variant="callout" weight={600} style={{ color: c.accentText }}>
              {t.newNote}
            </T>
          </PressableScale>
        </View>
      ) : null}

      <InviteSheet open={sheet === 'invite'} onClose={() => setSheet(null)} secret={session.ref.secret} name={name} />
      <GroupMenu
        open={sheet === 'more'}
        onClose={() => setSheet(null)}
        groupId={session.id}
        name={name}
        onTrash={() => setSheet('trash')}
        onBackups={() => setSheet('backups')}
      />
      <TrashSheet open={sheet === 'trash'} onClose={() => setSheet(null)} groupId={session.id} />
      <BackupsSheet open={sheet === 'backups'} onClose={() => setSheet(null)} groupId={session.id} />
    </View>
  );
}

const Gap = () => <View style={{ height: space.sm }} />;

function Members({ members, me, here }: { members: Member[]; me: string; here: ReadonlySet<string> }) {
  const t = useT();
  const { c } = useTheme();
  if (members.length === 0) return null;
  const online = (m: Member) => m.id === me || here.has(m.id);
  // You first, then whoever is here now: the rest of a big group is behind the number.
  const rank = (m: Member) => (m.id === me ? 0 : here.has(m.id) ? 1 : 2);
  const sorted = [...members].sort((a, b) => rank(a) - rank(b));
  const extra = sorted.length - MEMBERS_SHOWN;
  return (
    <View style={styles.members}>
      {sorted.slice(0, MEMBERS_SHOWN).map((m) => {
        const label = m.id === me ? t.you : m.name;
        return (
          <View
            key={m.id}
            accessible
            accessibilityLabel={online(m) ? `${label}, ${t.onlineNow}` : label}
            style={[styles.member, { backgroundColor: c.surface, borderColor: c.border }]}
          >
            <View>
              <Avatar name={m.name} color={m.color} size={22} />
              {online(m) ? <View style={[styles.onlineDot, { backgroundColor: c.accent, borderColor: c.surface }]} /> : null}
            </View>
            <T variant="caption" numberOfLines={1} style={{ flexShrink: 1 }}>
              {label}
            </T>
          </View>
        );
      })}
      {extra > 0 ? (
        <View style={[styles.member, { backgroundColor: c.sunken, borderColor: c.border, paddingStart: space.md }]}>
          <T variant="caption" tone="muted">
            +{extra}
          </T>
        </View>
      ) : null}
    </View>
  );
}

function SearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  const { c, lang } = useTheme();
  return (
    <View style={[styles.search, { backgroundColor: c.surface, borderColor: c.border }]}>
      <Search size={17} color={c.faint} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={t.search}
        placeholderTextColor={c.faint}
        style={[styles.searchInput, font(400, lang === 'ar'), { color: c.text, textAlign: lang === 'ar' ? 'right' : 'left' }]}
        accessibilityLabel={t.search}
        returnKeyType="search"
        inputMode="search"
        autoComplete="off"
        autoCorrect={false}
      />
      {value ? (
        <PressableScale accessibilityLabel={t.clear} hitSlop={10} onPress={() => onChange('')} style={styles.clear}>
          <X size={16} color={c.muted} />
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  inner: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' },
  hero: { flexDirection: 'row', alignItems: 'center', gap: space.lg, marginTop: space.md, marginBottom: space.lg },
  members: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.xl },
  member: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 34,
    paddingStart: 6,
    paddingEnd: space.md,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 180,
  },
  onlineDot: { position: 'absolute', end: -2, bottom: -2, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: space.md,
  },
  // 16 px: iPhones zoom the page into any smaller field.
  searchInput: { flex: 1, minWidth: 0, fontSize: 16, minHeight: 42, outlineWidth: 0 },
  clear: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  fabHost: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  fab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 52,
    paddingHorizontal: space.xl,
    borderRadius: radius.pill,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
});
