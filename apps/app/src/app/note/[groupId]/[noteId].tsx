import { useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { History, Layers } from 'lucide-react-native';
import type { EditorPalette, SelectionInfo } from '@halaqa/core';
import NoteEditor, { type NoteEditorRef } from '../../../editor/NoteEditor';
import { useCards, useNote, usePresence, useProfile, useSession } from '../../../data/hooks';
import { useEditorBridge } from '../../../features/useEditorBridge';
import { pickImageAsDataUrl } from '../../../features/pickImage';
import { CardSheet } from '../../../features/CardSheet';
import { HistorySheet } from '../../../features/HistorySheet';
import { NoteCardsSheet } from '../../../features/NoteCardsSheet';
import { useT } from '../../../lib/i18n';
import { AvatarStack } from '../../../ui/Avatar';
import { SyncPill } from '../../../ui/SyncPill';
import { T } from '../../../ui/Text';
import { useToast } from '../../../ui/Toast';
import { RoundButton, TopBar } from '../../../ui/TopBar';

import { useTheme } from '../../../ui/ThemeProvider';

export default function NoteScreen() {
  const { groupId, noteId } = useLocalSearchParams<{ groupId: string; noteId: string }>();
  const t = useT();
  const { c } = useTheme();
  const toast = useToast();
  const session = useSession(groupId);
  const note = useNote(groupId, noteId);
  const profile = useProfile();
  const here = usePresence(groupId).filter((p) => p.noteId === noteId);
  const cards = useCards(groupId, noteId);
  const editorRef = useRef<NoteEditorRef>(null);
  const bridge = useEditorBridge(session, noteId, editorRef);
  const [selection, setSelection] = useState<SelectionInfo | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [cardsOpen, setCardsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const palette = useMemo<EditorPalette>(
    () => ({
      scheme: c.scheme,
      text: c.text,
      textMuted: c.muted,
      background: c.bg,
      surface: c.surface,
      border: c.border,
      accent: c.accent,
      accentSoft: c.accentSoft,
      highlight: c.highlight,
    }),
    [c],
  );
  const strings = useMemo(
    () => ({ untitled: t.untitled, placeholder: t.editorPlaceholder, makeCard: t.makeCard, heading: t.heading, done: t.done, mathHint: t.mathHint }),
    [t],
  );
  const user = useMemo(() => ({ id: profile.id, name: profile.name, color: profile.color }), [profile.id, profile.name, profile.color]);

  if (!session || !noteId) return <TopBar />;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar
        title={note?.title || ''}
        right={
          <>
            {here.length > 0 ? <AvatarStack people={here.map((h) => h.user)} size={26} max={3} /> : null}
            <SyncPill groupId={groupId} compact />
            <RoundButton
              label={`${t.cards} (${cards.length})`}
              onPress={() => setCardsOpen(true)}
              icon={
                <View>
                  <Layers size={18} color={c.text} />
                  {cards.length > 0 ? (
                    <View style={[styles.count, { backgroundColor: c.accent, borderColor: c.surface }]}>
                      <T variant="micro" style={{ color: c.accentText, fontSize: 9, lineHeight: 11 }}>
                        {cards.length}
                      </T>
                    </View>
                  ) : null}
                </View>
              }
            />
            <RoundButton label={t.history} onPress={() => setHistoryOpen(true)} icon={<History size={18} color={c.text} />} />
          </>
        }
      />
      {/* On the web the editor renders inline, so it needs its own scroller to keep the top bar in place. */}
      <EditorScroller>
        <NoteEditor
          ref={editorRef}
          noteId={noteId}
          user={user}
          palette={palette}
          editable
          strings={strings}
          onReady={bridge.onReady}
          onLocalUpdate={bridge.onLocalUpdate}
          onCursor={bridge.onCursor}
          onMakeCard={async (sel) => {
            setSelection(sel);
            setCardOpen(true);
          }}
          onRequestImage={async () => {
            const img = await pickImageAsDataUrl().catch(() => null);
            if (img) editorRef.current?.insertImage(img.dataUrl, img.alt);
          }}
          dom={{ style: { flex: 1 }, containerStyle: { flex: 1 }, scrollEnabled: true, keyboardDisplayRequiresUserAction: false }}
        />
      </EditorScroller>
      <CardSheet
        open={cardOpen}
        selection={selection}
        groupId={groupId}
        noteId={noteId}
        onClose={() => setCardOpen(false)}
        onSaved={() => {
          setCardOpen(false);
          editorRef.current?.markCard();
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          toast(t.cardSaved);
        }}
      />
      <NoteCardsSheet open={cardsOpen} onClose={() => setCardsOpen(false)} groupId={groupId} noteId={noteId} />
      <HistorySheet open={historyOpen} onClose={() => setHistoryOpen(false)} groupId={groupId} noteId={noteId} />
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
  count: { position: 'absolute', top: -6, right: -9, minWidth: 15, height: 15, borderRadius: 8, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
});

