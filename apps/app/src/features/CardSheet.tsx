import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { addCard, type SelectionInfo } from '@halaqa/core';
import { getStore } from '../data/store';
import { useT } from '../lib/i18n';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { T } from '../ui/Text';
import { space } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';
import { useInputStyle } from './GroupSheets';

/**
 * Highlight -> card. The highlighted words become the answer and the sentence around
 * them becomes a fill-in-the-blank question, which is usually the card you wanted;
 * both stay editable before saving.
 */
export function draftFromSelection(sel: SelectionInfo): { front: string; back: string } {
  const answer = sel.text.trim();
  const context = sel.context.trim();
  if (context && context !== answer && context.includes(answer) && context.length < 400) {
    return { front: context.replace(answer, '____'), back: answer };
  }
  return { front: '', back: answer };
}

export function CardSheet({
  open,
  selection,
  groupId,
  noteId,
  onClose,
  onSaved,
}: {
  open: boolean;
  selection: SelectionInfo | null;
  groupId: string;
  noteId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const { c } = useTheme();
  const input = useInputStyle();
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  useEffect(() => {
    if (open && selection) {
      const d = draftFromSelection(selection);
      setFront(d.front);
      setBack(d.back);
    }
  }, [open, selection]);
  const save = () => {
    const session = getStore().session(groupId);
    if (!session || !front.trim() || !back.trim()) return;
    addCard(session.doc, { noteId, front, back, quote: selection?.context ?? '', by: getStore().profile.id });
    onSaved();
  };
  return (
    <Sheet open={open} onClose={onClose} title={t.makeCard} scroll>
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
      <T variant="caption" tone="faint" style={{ marginTop: space.sm }}>
        {t.clozeHint}
      </T>
      <View style={styles.row}>
        <Button label={t.cancel} kind="secondary" style={{ flex: 1 }} onPress={onClose} />
        <Button label={t.save} style={{ flex: 1 }} disabled={!front.trim() || !back.trim()} onPress={save} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: space.sm },
  multi: { height: undefined, minHeight: 72, paddingTop: 12, paddingBottom: 12, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: space.sm, marginTop: space.xl },
});
