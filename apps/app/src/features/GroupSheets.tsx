import { useState } from 'react';
import { TextInput } from 'react-native';
import { router } from 'expo-router';
import { parseInvite } from '@halaqa/core';
import { getStore } from '../data/store';
import { useT } from '../lib/i18n';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { T } from '../ui/Text';
import { useInputStyle } from '../ui/Field';
import { useAction } from '../ui/useAction';
import { space } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';

const openGroup = (groupId: string) => router.push({ pathname: '/group/[groupId]', params: { groupId } });

export function NewGroupSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const { c } = useTheme();
  const input = useInputStyle();
  const [name, setName] = useState('');
  const [busy, run] = useAction();
  const create = () => {
    if (!name.trim()) return;
    run(async () => {
      const session = await getStore().createGroup(name.trim());
      setName('');
      onClose();
      openGroup(session.id);
    });
  };
  return (
    <Sheet open={open} onClose={onClose} title={t.newGroup}>
      <T variant="caption" tone="muted" style={{ marginBottom: space.sm }}>
        {t.groupName}
      </T>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder={t.groupNamePlaceholder}
        placeholderTextColor={c.faint}
        autoFocus
        autoComplete="off"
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
  const [busy, run] = useAction();
  const join = () => {
    const invite = parseInvite(link);
    if (!invite) {
      setError(t.invalidInvite);
      return;
    }
    run(async () => {
      const session = await getStore().joinGroup(invite.secret, invite.name);
      setLink('');
      setError('');
      onClose();
      openGroup(session.id);
    });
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
        autoComplete="off"
        autoCorrect={false}
        spellCheck={false}
        inputMode="url"
        returnKeyType="go"
        onSubmitEditing={join}
        style={[input, { textAlign: 'left', writingDirection: 'ltr' }]}
        accessibilityLabel={t.joinTitle}
      />
      {error ? (
        <T variant="caption" tone="danger" accessibilityRole="alert" style={{ marginTop: space.sm }}>
          {error}
        </T>
      ) : null}
      <Button label={t.join} size="lg" loading={busy} disabled={!link.trim()} onPress={join} style={{ marginTop: space.lg }} />
    </Sheet>
  );
}
