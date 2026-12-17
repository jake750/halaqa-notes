import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';
import { listGroups, updateProfile } from '@halaqa/core';
import { addSampleContent } from '../data/sample';
import { getStore } from '../data/store';
import { useProfile } from '../data/hooks';
import { setSetting } from '../data/settings';
import { useT } from '../lib/i18n';
import { useInputStyle } from '../ui/Field';
import { Logo } from '../ui/Logo';
import { Button } from '../ui/Button';
import { PressableScale } from '../ui/Pressable';
import { Screen } from '../ui/Screen';
import { T } from '../ui/Text';
import { radius, space, STAGGER_MS } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';

export default function Welcome() {
  const t = useT();
  const { c, lang } = useTheme();
  const profile = useProfile();
  const input = useInputStyle();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  if (profile.name) return <Redirect href="/" />;

  const start = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    const store = getStore();
    updateProfile(store.personal, { name: trimmed });
    store.profile = { ...store.profile, name: trimmed };
    const invite = store.pendingInvite;
    store.pendingInvite = null;
    if (invite) {
      // Came from an invite link: join that group and open it, no sample group needed.
      const session = await store.joinGroup(invite.secret, invite.name);
      store.syncMemberships();
      router.replace('/');
      router.push({ pathname: '/group/[groupId]', params: { groupId: session.id } });
      return;
    }
    if (listGroups(store.personal).length === 0) {
      const session = await store.createGroup(t.firstGroupName);
      addSampleContent(session.doc, store.profile.id);
    }
    store.syncMemberships();
    router.replace('/');
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <View style={styles.wrap}>
          <View style={styles.langRow}>
            {(['en', 'ar'] as const).map((l) => (
              <PressableScale
                key={l}
                onPress={() => setSetting('lang', l)}
                accessibilityState={{ selected: lang === l }}
                style={[styles.lang, { backgroundColor: lang === l ? c.accentSoft : 'transparent' }]}
              >
                <T variant="caption" weight={600} tone={lang === l ? 'accent' : 'muted'}>
                  {l === 'en' ? 'English' : 'العربية'}
                </T>
              </PressableScale>
            ))}
          </View>
          <Animated.View entering={ZoomIn.springify().damping(12)} style={styles.logo}>
            <Logo size={88} />
          </Animated.View>
          <Animated.View entering={FadeInDown.springify().damping(18).delay(STAGGER_MS * 2)}>
            <T variant="display" align="center">
              {t.welcomeTitle}
            </T>
          </Animated.View>
          <Animated.View entering={FadeInDown.springify().damping(18).delay(STAGGER_MS * 3)}>
            <T tone="muted" align="center" style={styles.body}>
              {t.welcomeBody}
            </T>
          </Animated.View>
          <Animated.View entering={FadeInDown.springify().damping(18).delay(STAGGER_MS * 4)} style={styles.form}>
            <T variant="caption" tone="muted" style={{ marginBottom: space.sm }}>
              {t.welcomeName}
            </T>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder={t.namePlaceholder}
              placeholderTextColor={c.faint}
              autoFocus={Platform.OS === 'web'}
              maxLength={40}
              autoComplete="name"
              returnKeyType="go"
              onSubmitEditing={start}
              style={input}
              accessibilityLabel={t.yourName}
            />
            <Button label={t.getStarted} size="lg" loading={busy} disabled={!name.trim()} onPress={start} style={{ marginTop: space.lg }} />
            <Button label={t.haveRecovery} kind="ghost" onPress={() => router.push('/restore')} style={{ marginTop: space.sm }} />
          </Animated.View>
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', maxWidth: 440, width: '100%', alignSelf: 'center', paddingVertical: space.xxl },
  langRow: { flexDirection: 'row', alignSelf: 'center', gap: space.xs, marginBottom: space.xxxl },
  lang: { paddingHorizontal: space.md, height: 32, justifyContent: 'center', borderRadius: radius.pill },
  logo: { alignSelf: 'center', marginBottom: space.xxl },
  body: { marginTop: space.md, maxWidth: 360, alignSelf: 'center' },
  form: { marginTop: space.xxxl },
});
