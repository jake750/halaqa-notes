import { useMemo, useState } from 'react';
import { Platform, Share, StyleSheet, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArchiveRestore, Copy, LogOut, MoreHorizontal, NotebookPen, Plus, Search, Share2, Trash2, UserPlus } from '../../ui/icons';
import { createNote, inviteUrl, renameGroup } from '@halaqa/core';
import { useGroupInfo, useMembers, useNoteSummaries, useNotes, usePresence, useProfile, useSession, useSync } from '../../data/hooks';
import { BackupsSheet } from '../../features/BackupsSheet';
import { TrashSheet } from '../../features/TrashSheet';
import { getStore } from '../../data/store';
import { WEB_BASE } from '../../lib/config';
import { useT } from '../../lib/i18n';
import { useInputStyle } from '../../ui/Field';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { GroupTile } from '../../ui/GroupTile';
import { NoteRow } from '../../ui/NoteRow';
import { PressableScale } from '../../ui/Pressable';
import { MAX_WIDTH } from '../../ui/Screen';
import { Sheet } from '../../ui/Sheet';
import { SyncPill } from '../../ui/SyncPill';
import { T } from '../../ui/Text';
import { useToast } from '../../ui/Toast';
import { RoundButton, TopBar } from '../../ui/TopBar';
import { font, radius, space, STAGGER_MS } from '../../ui/theme';
import { useTheme } from '../../ui/ThemeProvider';

export default function GroupScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const t = useT();
  const { c, lang } = useTheme();
  const insets = useSafeAreaInsets();
  const session = useSession(groupId);
  const info = useGroupInfo(groupId);
  const notes = useNoteSummaries(groupId);
  const members = useMembers(groupId);
  const here = usePresence(groupId);
  const sync = useSync(groupId);
  const profile = useProfile();
  const [query, setQuery] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter((n) => n.title.toLowerCase().includes(q) || n.preview.toLowerCase().includes(q));
  }, [notes, query]);

  if (!session) {
    return (
      <View style={{ flex: 1 }}>
        <TopBar />
      </View>
    );
  }
  const name = info?.name || session.ref.name;
  const waiting = !sync.hasSyncedOnce && !info?.name;

  const newNote = () => {
    const id = createNote(session.doc, { by: profile.id });
    router.push({ pathname: '/note/[groupId]/[noteId]', params: { groupId: session.id, noteId: id } });
  };

  return (
    <View style={{ flex: 1 }}>
      <TopBar
        right={
          <>
            <SyncPill groupId={groupId} compact />
            <RoundButton label={t.invite} onPress={() => setInviteOpen(true)} icon={<UserPlus size={18} color={c.text} />} />
            <RoundButton label={t.more} onPress={() => setMoreOpen(true)} icon={<MoreHorizontal size={18} color={c.text} />} />
          </>
        }
      />
      <Animated.ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: insets.bottom + 120 }}
      >
        <View style={styles.inner}>
          <View style={styles.hero}>
            <GroupTile id={session.id} name={name} emoji={info?.emoji} size={56} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T variant="title" numberOfLines={2}>
                {name}
              </T>
              <T variant="caption" tone="muted">
                {waiting ? t.joining : `${t.notesCount(notes.length)} · ${t.members(Math.max(1, members.length))}`}
              </T>
            </View>
          </View>

          {members.length > 0 ? (
            <View style={styles.members}>
              {members.map((m) => {
                const online = m.id === profile.id || here.some((h) => h.user.id === m.id);
                return (
                  <View key={m.id} style={[styles.member, { backgroundColor: c.surface, borderColor: c.border }]}>
                    <View>
                      <Avatar name={m.name} color={m.color} size={22} />
                      {online ? <View style={[styles.onlineDot, { backgroundColor: c.accent, borderColor: c.surface }]} /> : null}
                    </View>
                    <T variant="caption" numberOfLines={1}>
                      {m.id === profile.id ? t.you : m.name}
                    </T>
                  </View>
                );
              })}
            </View>
          ) : null}

          {waiting ? (
            <View style={[styles.empty, { borderColor: c.border }]}>
              <T variant="heading" align="center">
                {t.joining}
              </T>
              <T tone="muted" align="center" style={{ marginTop: space.sm }}>
                {sync.state === 'offline' ? t.joiningOffline : t.syncConnectingLong}
              </T>
            </View>
          ) : notes.length === 0 ? (
            <View style={[styles.empty, { borderColor: c.border }]}>
              <NotebookPen size={28} color={c.accent} />
              <T variant="heading" align="center" style={{ marginTop: space.md }}>
                {t.noNotes}
              </T>
              <T tone="muted" align="center" style={{ marginTop: space.sm, maxWidth: 320 }}>
                {t.noNotesSub}
              </T>
              <Button label={t.newNote} onPress={newNote} style={{ marginTop: space.lg }} icon={<Plus size={18} color={c.accentText} />} />
            </View>
          ) : (
            <>
              {notes.length > 4 ? (
                <View style={[styles.search, { backgroundColor: c.surface, borderColor: c.border }]}>
                  <Search size={17} color={c.faint} />
                  <TextInput
                    value={query}
                    onChangeText={setQuery}
                    placeholder={t.search}
                    placeholderTextColor={c.faint}
                    style={[styles.searchInput, font(400, lang === 'ar'), { color: c.text, textAlign: lang === 'ar' ? 'right' : 'left' }]}
                    accessibilityLabel={t.search}
                  />
                </View>
              ) : null}
              <View style={{ gap: space.sm }}>
                {filtered.map((n, i) => (
                  <Animated.View key={n.id} layout={LinearTransition.springify().damping(20)} entering={FadeInDown.springify().damping(18).delay(Math.min(i, 8) * STAGGER_MS)}>
                    <NoteRow note={n} here={here.filter((h) => h.noteId === n.id)} />
                  </Animated.View>
                ))}
              </View>
            </>
          )}
        </View>
      </Animated.ScrollView>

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

      <InviteSheet open={inviteOpen} onClose={() => setInviteOpen(false)} secret={session.ref.secret} name={name} />
      <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} groupId={session.id} name={name} />
    </View>
  );
}

function InviteSheet({ open, onClose, secret, name }: { open: boolean; onClose: () => void; secret: string; name: string }) {
  const t = useT();
  const { c } = useTheme();
  const toast = useToast();
  const url = inviteUrl(WEB_BASE, { secret, name });
  return (
    <Sheet open={open} onClose={onClose} title={t.inviteTitle}>
      <T tone="muted">{t.inviteBody}</T>
      <View style={[styles.link, { backgroundColor: c.sunken, borderColor: c.border }]}>
        <T variant="caption" numberOfLines={2} selectable style={{ fontFamily: Platform.select({ web: 'ui-monospace, monospace', default: 'monospace' }) }}>
          {url}
        </T>
      </View>
      <View style={styles.row2}>
        <Button
          label={t.copyLink}
          kind="secondary"
          style={{ flex: 1 }}
          icon={<Copy size={17} color={c.text} />}
          onPress={async () => {
            await Clipboard.setStringAsync(url);
            toast(t.copied);
          }}
        />
        <Button
          label={t.share}
          style={{ flex: 1 }}
          icon={<Share2 size={17} color={c.accentText} />}
          onPress={async () => {
            if (Platform.OS === 'web' && !(navigator as Navigator & { share?: unknown }).share) {
              await Clipboard.setStringAsync(url);
              toast(t.copied);
              return;
            }
            await Share.share({ message: `${name}: ${url}`, url }).catch(() => {});
          }}
        />
      </View>
    </Sheet>
  );
}

function MoreSheet({ open, onClose, groupId, name }: { open: boolean; onClose: () => void; groupId: string; name: string }) {
  const t = useT();
  const { c } = useTheme();
  const input = useInputStyle();
  const session = useSession(groupId);
  const trashed = useNotes(groupId, true);
  const [value, setValue] = useState(name);
  const [confirm, setConfirm] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [backupsOpen, setBackupsOpen] = useState(false);
  const rename = () => {
    if (session && value.trim()) renameGroup(session.doc, value.trim());
  };
  return (
    <>
    <TrashSheet open={trashOpen} onClose={() => setTrashOpen(false)} groupId={groupId} />
    <BackupsSheet open={backupsOpen} onClose={() => setBackupsOpen(false)} groupId={groupId} />
    <Sheet
      open={open}
      onClose={() => {
        setConfirm(false);
        onClose();
      }}
      title={t.more}
    >
      <T variant="caption" tone="muted" style={{ marginBottom: space.sm }}>
        {t.groupName}
      </T>
      <TextInput
        value={value}
        onChangeText={setValue}
        onEndEditing={rename}
        onSubmitEditing={() => {
          rename();
          onClose();
        }}
        maxLength={60}
        style={input}
        accessibilityLabel={t.groupName}
      />
      <View style={{ gap: space.sm, marginTop: space.xl, marginBottom: space.xl }}>
        <Button
          label={t.trashCount(trashed.length)}
          kind="secondary"
          icon={<Trash2 size={17} color={c.text} />}
          onPress={() => {
            onClose();
            setTrashOpen(true);
          }}
        />
        <Button
          label={t.serverBackups}
          kind="secondary"
          icon={<ArchiveRestore size={17} color={c.text} />}
          onPress={() => {
            onClose();
            setBackupsOpen(true);
          }}
        />
      </View>
      {confirm ? (
        <Animated.View entering={FadeInDown.springify().damping(18)}>
          <T tone="muted" style={{ marginBottom: space.md }}>
            {t.leaveConfirm}
          </T>
          <View style={styles.row2}>
            <Button label={t.cancel} kind="secondary" style={{ flex: 1 }} onPress={() => setConfirm(false)} />
            <Button
              label={t.leaveGroup}
              kind="danger"
              style={{ flex: 1 }}
              onPress={async () => {
                onClose();
                router.replace('/');
                await getStore().leaveGroup(groupId);
              }}
            />
          </View>
        </Animated.View>
      ) : (
        <Button label={t.leaveGroup} kind="danger" icon={<LogOut size={17} color={c.danger} />} onPress={() => setConfirm(true)} />
      )}
    </Sheet>
    </>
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
    height: 34,
    paddingStart: 6,
    paddingEnd: space.md,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 180,
  },
  onlineDot: { position: 'absolute', right: -2, bottom: -2, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  empty: { alignItems: 'center', padding: space.xxl, borderRadius: radius.xl, borderWidth: 1, borderStyle: 'dashed', marginTop: space.md },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    height: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: space.md,
  },
  searchInput: { flex: 1, fontSize: 15, height: '100%' },
  fabHost: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  fab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    height: 52,
    paddingHorizontal: space.xl,
    borderRadius: radius.pill,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  link: { marginTop: space.lg, padding: space.md, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  row2: { flexDirection: 'row', gap: space.sm, marginTop: space.lg },
});
