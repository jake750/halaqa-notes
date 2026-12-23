import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { addCard, updateCard, type Card, type SelectionInfo } from '@halaqa/core';
import { useProfile, useSession } from '../data/hooks';
import { draftFromSelection } from './cards';
import { useT } from '../lib/i18n';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { T } from '../ui/Text';
import { space } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';
import { useInputStyle } from '../ui/Field';

/** Make a card from a highlight, or edit an existing card (`card`). */
export function CardSheet({
  open,
  selection = null,
  card = null,
  groupId,
  noteId,
  onClose,
  onSaved,
}: {
  open: boolean;
  selection?: SelectionInfo | null;
  card?: Card | null;
  groupId: string;
  noteId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const key = card ? `card:${card.id}` : selection ? `${selection.text}|${selection.context}|${selection.offset ?? ''}` : 'none';
  return (
    <Sheet open={open} onClose={onClose} title={card ? t.editCard : t.makeCard}>
      {/* Keyed so each new highlight (or card) starts a fresh draft. */}
      <CardForm key={key} selection={selection} card={card} groupId={groupId} noteId={noteId} onClose={onClose} onSaved={onSaved} />
    </Sheet>
  );
}

function CardForm({
  selection,
  card,
  groupId,
  noteId,
  onClose,
  onSaved,
}: {
  selection: SelectionInfo | null;
  card: Card | null;
  groupId: string;
  noteId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const { c } = useTheme();
  const input = useInputStyle();
  const session = useSession(groupId);
  const profile = useProfile();
  const [draft] = useState(() => card ?? (selection ? draftFromSelection(selection) : { front: '', back: '' }));
  const [front, setFront] = useState(draft.front);
  const [back, setBack] = useState(draft.back);
  const save = () => {
    if (!session || !front.trim() || !back.trim()) return;
    if (card) updateCard(session.doc, card.id, { front: front.trim(), back: back.trim() });
    else addCard(session.doc, { noteId, front: front.trim(), back: back.trim(), quote: selection?.context.trim() ?? '', by: profile.id });
    onSaved();
  };
  return (
    <>
      <T variant="caption" tone="muted" style={styles.label}>
        {t.cardFront}
      </T>
      <TextInput
        value={front}
        onChangeText={setFront}
        placeholder={t.cardFrontPlaceholder}
        placeholderTextColor={c.faint}
        multiline
        autoFocus={!front}
        style={[input, styles.multi]}
        accessibilityLabel={t.cardFront}
      />
      <T variant="caption" tone="muted" style={[styles.label, { marginTop: space.lg }]}>
        {t.cardBack}
      </T>
      <TextInput
        value={back}
        onChangeText={setBack}
        placeholder={t.cardBackPlaceholder}
        placeholderTextColor={c.faint}
        multiline
        style={[input, styles.multi]}
        accessibilityLabel={t.cardBack}
      />
      {card ? null : (
        <T variant="caption" tone="faint" style={{ marginTop: space.sm }}>
          {t.clozeHint}
        </T>
      )}
      <View style={styles.row}>
        <Button label={t.cancel} kind="secondary" style={{ flex: 1 }} onPress={onClose} />
        <Button label={t.save} style={{ flex: 1 }} disabled={!front.trim() || !back.trim()} onPress={save} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: space.sm },
  multi: { minHeight: 72, maxHeight: 220, paddingTop: 12, paddingBottom: 12, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: space.sm, marginTop: space.xl },
});
