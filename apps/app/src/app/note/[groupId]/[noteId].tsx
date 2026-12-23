import { Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { History, Layers, MoreHorizontal, RotateCcw, Trash2 } from '../../../ui/icons';
import { setNoteTrashed } from '@halaqa/core';
import type { EditorPalette, SelectionInfo } from '@halaqa/core';
import type { NoteEditorRef } from '../../../editor/NoteEditor';
import { NoteEditorView } from '../../../editor/LazyNoteEditor';
import { useCards, useGroupInfo, useGroupRefs, useNote, usePresence, useProfile, useSession } from '../../../data/hooks';
import { EditorBoundary } from '../../../features/EditorBoundary';
import { useEditorBridge } from '../../../features/useEditorBridge';
import { pickImageAsDataUrl } from '../../../features/pickImage';
import { CardSheet } from '../../../features/CardSheet';
import { HistorySheet } from '../../../features/HistorySheet';
import { NoteCardsSheet } from '../../../features/NoteCardsSheet';
import { useT } from '../../../lib/i18n';
import { usePageTitle } from '../../../lib/usePageTitle';
import { AvatarStack } from '../../../ui/Avatar';
import { Button } from '../../../ui/Button';
import { EmptyState } from '../../../ui/EmptyState';
import { Sheet } from '../../../ui/Sheet';
import { SyncPill } from '../../../ui/SyncPill';
import { T } from '../../../ui/Text';
import { useToast } from '../../../ui/Toast';
import { goBack, RoundButton, TopBar } from '../../../ui/TopBar';
import { space } from '../../../ui/theme';
import { useTheme } from '../../../ui/ThemeProvider';

type SheetName = 'card' | 'cards' | 'history' | 'menu' | null;

export default function NoteScreen() {
  const { groupId, noteId } = useLocalSearchParams<{
    groupId: string;
    noteId: string;
  }>();
  const t = useT();
  const { c, rtl } = useTheme();
  const toast = useToast();
  const session = useSession(groupId);
  const info = useGroupInfo(groupId);
  const listed = useGroupRefs().some((g) => g.id === groupId);
  const note = useNote(groupId, noteId);
  usePageTitle(note ? note.title || t.untitled : undefined);
  const profile = useProfile();
  const here = usePresence(groupId).filter((p) => p.noteId === noteId);
  const cards = useCards(groupId, noteId);
  const editorRef = useRef<NoteEditorRef>(null);
  const onEmptyTrashed = useCallback(() => toast(t.emptyNoteTrashed, { tone: 'plain' }), [toast, t]);
  const bridge = useEditorBridge(session, noteId, editorRef, onEmptyTrashed);
  const [selection, setSelection] = useState<SelectionInfo | null>(null);
  const [sheet, setSheet] = useState<SheetName>(null);
  /** The note is being trashed from here: keep showing it while the screen slides away. */
  const [leaving, setLeaving] = useState(false);
  const close = () => setSheet(null);
  /** Where "back" leads when the note was opened straight from a link. */
  const group = `/group/${groupId}`;

  const palette = useMemo<EditorPalette>(
    () => ({
      scheme: c.scheme,
      text: c.text,
      textMuted: c.muted,
      background: c.bg,
      surface: c.surface,
      border: c.border,
      accent: c.accent,
      accentText: c.accentText,
      accentSoft: c.accentSoft,
      highlight: c.highlight,
    }),
    [c],
  );
  const strings = useMemo(
    () => ({
      untitled: t.untitled,
      placeholder: t.editorPlaceholder,
      makeCard: t.makeCard,
      heading: t.heading,
      done: t.done,
      cancel: t.cancel,
      guest: t.guest,
      mathHint: t.mathHint,
      mathError: t.mathError,
      tools: t.tools,
    }),
    [t],
  );
  const user = useMemo(() => ({ id: profile.id, name: profile.name, color: profile.color }), [profile.id, profile.name, profile.color]);

  if (!session || !noteId) {
    return (
      <Problem title={listed ? t.groupOpening : t.groupGone} body={listed ? t.groupOpeningSub : t.groupGoneSub}>
        <Button label={t.goHome} onPress={() => router.dismissTo('/')} />
      </Problem>
    );
  }
  if (!note) {
    // Opened from a link before the group arrived, or deleted for good by someone.
    if (!info?.loaded) return <Problem title={t.joining} body={t.syncConnectingLong} />;
    return (
      <Problem fallback={group} title={t.noteGone} body={t.noteGoneSub}>
        <Button label={t.back} onPress={() => goBack(group)} />
      </Problem>
    );
  }
  if (note.trashed && !leaving) {
    return (
      <Problem fallback={group} title={t.noteInTrash} body={t.noteInTrashSub}>
        <Button label={t.restoreNote} icon={<RotateCcw size={17} color={c.accentText} />} onPress={() => setNoteTrashed(session.doc, noteId, false)} />
        <Button label={t.back} kind="secondary" onPress={() => goBack(group)} />
      </Problem>
    );
  }

  const trash = () => {
    const doc = session.doc;
    setLeaving(true);
    setSheet(null);
    setNoteTrashed(doc, noteId, true);
    goBack(group);
    toast(t.noteTrashed, { action: { label: t.undo, onPress: () => setNoteTrashed(doc, noteId, false) } });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar
        fallback={group}
        title={note.title}
        right={
          <>
            {here.length > 0 ? <AvatarStack people={here.map((h) => h.user)} size={26} max={3} /> : null}
            <SyncPill groupId={groupId} compact />
            <RoundButton
              label={t.cardsCount(cards.length)}
              onPress={() => setSheet('cards')}
              icon={
                <View>
                  <Layers size={18} color={c.text} />
                  {cards.length > 0 ? (
                    <View style={[styles.count, { backgroundColor: c.accent, borderColor: c.surface }]}>
                      <T variant="micro" align="center" allowFontScaling={false} style={{ color: c.accentText, fontSize: 9, lineHeight: 12 }}>
                        {cards.length > 99 ? '99+' : cards.length}
                      </T>
                    </View>
                  ) : null}
                </View>
              }
            />
            <RoundButton label={t.noteMenu} onPress={() => setSheet('menu')} icon={<MoreHorizontal size={18} color={c.text} />} />
          </>
        }
      />
      {/* On the web the editor renders inline, so it needs its own scroller to keep the top bar in place. */}
      <EditorScroller>
        <EditorBoundary>
          <Suspense fallback={<ActivityIndicator color={c.accent} style={{ marginTop: 48 }} />}>
            <NoteEditorView
              ref={editorRef}
              noteId={noteId}
              user={user}
              palette={palette}
              editable
              rtl={rtl}
              strings={strings}
              onReady={bridge.onReady}
              onLocalUpdate={bridge.onLocalUpdate}
              onCursor={bridge.onCursor}
              onMakeCard={async (sel) => {
                setSelection(sel);
                setSheet('card');
              }}
              onRequestImage={async () => {
                try {
                  const img = await pickImageAsDataUrl();
                  if (img) editorRef.current?.insertImage(img.dataUrl, img.alt);
                } catch (e) {
                  console.warn('[halaqa] could not add an image', e);
                  toast(t.imageFailed, { tone: 'error' });
                }
              }}
              onImageFailed={async () => toast(t.imageFailed, { tone: 'error' })}
              dom={{
                style: { flex: 1 },
                containerStyle: { flex: 1 },
                scrollEnabled: true,
                keyboardDisplayRequiresUserAction: false,
              }}
            />
          </Suspense>
        </EditorBoundary>
      </EditorScroller>
      <CardSheet
        open={sheet === 'card'}
        selection={selection}
        groupId={groupId}
        noteId={noteId}
        onClose={close}
        onSaved={() => {
          close();
          editorRef.current?.markCard();
          if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          toast(t.cardSaved);
        }}
      />
      <NoteCardsSheet open={sheet === 'cards'} onClose={close} groupId={groupId} noteId={noteId} />
      <HistorySheet open={sheet === 'history'} onClose={close} groupId={groupId} noteId={noteId} />
      <Sheet open={sheet === 'menu'} onClose={close} title={note.title || t.untitled}>
        <View style={{ gap: space.sm }}>
          <Button label={t.history} kind="secondary" icon={<History size={17} color={c.text} />} onPress={() => setSheet('history')} />
          <Button label={t.trash} kind="danger" icon={<Trash2 size={17} color={c.danger} />} onPress={trash} />
        </View>
      </Sheet>
    </View>
  );
}

/** The screen when there is no note to show: says why and what to do. */
function Problem({ title, body, fallback, children }: { title: string; body: string; fallback?: string; children?: React.ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar fallback={fallback} />
      <View style={styles.problem}>
        <EmptyState title={title} body={body}>
          {children}
        </EmptyState>
      </View>
    </View>
  );
}

function EditorScroller({ children }: { children: React.ReactNode }) {
  if (Platform.OS === 'web') {
    return (
      <ScrollView style={styles.editor} contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    );
  }
  return <View style={styles.editor}>{children}</View>;
}

const styles = StyleSheet.create({
  editor: { flex: 1 },
  problem: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: space.xl },
  count: {
    position: 'absolute',
    top: -6,
    end: -9,
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
});
