import { useEffect, useState } from 'react';
import { Platform, StyleSheet, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { parseRecovery, RestoreError } from '@halaqa/core';
import { getStore } from '../data/store';
import { recoveryFromRoute, scrubLocationHash } from '../lib/invite';
import { useT } from '../lib/i18n';
import { usePageTitle } from '../lib/usePageTitle';
import { Button } from '../ui/Button';
import { useInputStyle } from '../ui/Field';
import { Logo } from '../ui/Logo';
import { Screen } from '../ui/Screen';
import { T } from '../ui/Text';
import { useToast } from '../ui/Toast';
import { TopBar } from '../ui/TopBar';
import { space } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';

/** Opens a recovery link (…/restore#p=SECRET) or a pasted one: same profile, groups and reviews here. */
export default function Restore() {
  const t = useT();
  usePageTitle(t.restoreTitle);
  const { c } = useTheme();
  const toast = useToast();
  const input = useInputStyle();
  const params = useLocalSearchParams();
  const [link, setLink] = useState(() => {
    const secret = recoveryFromRoute(params, Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.href : undefined);
    return secret ? `#p=${secret}` : '';
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (Platform.OS === 'web') scrubLocationHash();
  }, []);

  const restore = async () => {
    if (busy) return;
    const secret = parseRecovery(link);
    if (!secret) {
      setError(t.invalidRecovery);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await getStore().restoreProfile(secret);
      toast(t.profileRestored);
      router.dismissTo('/');
    } catch (e) {
      const code = e instanceof RestoreError ? e.code : null;
      if (!code) console.error('[halaqa] could not restore the profile', e);
      setError(code === 'no-answer' ? t.restoreNoAnswer : code === 'no-profile' ? t.restoreNoProfile : t.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <TopBar />
      <Screen underBar>
        <View style={styles.wrap}>
          <View style={{ alignSelf: 'center', marginBottom: space.xl }}>
            <Logo size={64} />
          </View>
          <T variant="title" align="center" accessibilityRole="header">
            {t.restoreTitle}
          </T>
          <T tone="muted" align="center" style={{ marginTop: space.sm, marginBottom: space.xl }}>
            {t.restoreBody}
          </T>
          <TextInput
            value={link}
            onChangeText={(v) => {
              setLink(v);
              setError('');
            }}
            placeholder={t.recoveryPlaceholder}
            placeholderTextColor={c.faint}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect={false}
            spellCheck={false}
            returnKeyType="go"
            secureTextEntry={link.startsWith('#p=')}
            onSubmitEditing={restore}
            style={[input, { textAlign: 'left', writingDirection: 'ltr' }]}
            accessibilityLabel={t.recoveryPlaceholder}
          />
          {error ? (
            <T variant="caption" tone="danger" accessibilityRole="alert" style={{ marginTop: space.sm }}>
              {error}
            </T>
          ) : null}
          <Button label={busy ? t.restoring : t.restoreButton} size="lg" loading={busy} disabled={!link.trim()} onPress={restore} style={{ marginTop: space.lg }} />
        </View>
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { flex: 1, justifyContent: 'center', maxWidth: 420, width: '100%', alignSelf: 'center' } });
