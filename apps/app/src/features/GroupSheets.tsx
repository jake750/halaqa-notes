import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { parseInvite } from '@halaqa/core';
import { getStore } from '../data/store';
import { useT } from '../lib/i18n';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { T } from '../ui/Text';
import { font, radius, space } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';

export function useInputStyle() {
  const { c, lang } = useTheme();
  return [
    styles.input,
    font(400, lang === 'ar'),
    { backgroundColor: c.surface, borderColor: c.border, color: c.text, textAlign: lang === 'ar' ? ('right' as const) : ('left' as const) },
  ];
}

export function NewGroupSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const { c } = useTheme();
  const input = useInputStyle();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    const session = await getStore().createGroup(name.trim());
    setBusy(false);
    setName('');
    onClose();
    router.push({ pathname: '/group/[groupId]', params: { groupId: session.id } });
  };
  return (
    <Sheet open={open} onClose={onClose} title={t.newGroup}>
      <T variant="caption" tone="muted" style={styles.label}>
        {t.groupName}
      </T>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder={t.groupNamePlaceholder}
        placeholderTextColor={c.faint}
        autoFocus
        maxLength={60}
        returnKeyType="done"
        onSubmitEditing={create}
        style={input}
        accessibilityLabel={t.groupName}
      />
      <Button label={t.create} size="lg" loading={busy} disabled={!name.trim()} onPress={create} style={{ marginTop: space.lg }} />
    </Sheet>
  );
}

export function JoinGroupSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const { c } = useTheme();
  const input = useInputStyle();
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const join = async () => {
    const invite = parseInvite(link);
    if (!invite) {
      setError(t.invalidInvite);
      return;
    }
    const session = await getStore().joinGroup(invite.secret, invite.name);
    setLink('');
    setError('');
    onClose();
    router.push({ pathname: '/group/[groupId]', params: { groupId: session.id } });
  };
  return (
    <Sheet open={open} onClose={onClose} title={t.joinTitle}>
      <T tone="muted" style={{ marginBottom: space.md }}>
        {t.joinBody}
      </T>
      <TextInput
        value={link}
        onChangeText={(v) => {
          setLink(v);
          setError('');
        }}
        placeholder={t.joinPlaceholder}
        placeholderTextColor={c.faint}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        onSubmitEditing={join}
        style={[input, { textAlign: 'left' }]}
        accessibilityLabel={t.joinTitle}
      />
      {error ? (
        <T variant="caption" tone="danger" style={{ marginTop: space.sm }}>
          {error}
        </T>
      ) : null}
      <Button label={t.join} size="lg" disabled={!link.trim()} onPress={join} style={{ marginTop: space.lg }} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: space.sm },
  input: { height: 50, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.lg, fontSize: 16 },
});

export const sheetStyles = styles;
export { View };
