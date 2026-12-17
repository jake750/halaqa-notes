import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { parseInvite, roomIdFor, type Invite } from '@halaqa/core';
import { useProfile } from '../data/hooks';
import { getStore } from '../data/store';
import { useT } from '../lib/i18n';
import { Button } from '../ui/Button';
import { GroupTile } from '../ui/GroupTile';
import { Screen } from '../ui/Screen';
import { T } from '../ui/Text';
import { space } from '../ui/theme';

/** Opens invite links: https://…/join#k=SECRET&n=NAME (web) or halaqa://join?k=…&n=… (app). */
export default function Join() {
  const t = useT();
  const params = useLocalSearchParams<{ k?: string; n?: string }>();
  const profile = useProfile();
  const [invite, setInvite] = useState<Invite | null | undefined>(undefined);

  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location.hash) {
      setInvite(parseInvite(window.location.href));
      // Keep the secret out of browser history once it has been read.
      window.history.replaceState(null, '', window.location.pathname);
    } else if (params.k) {
      setInvite(parseInvite(`?k=${params.k}&n=${encodeURIComponent(params.n ?? '')}`));
    } else setInvite(null);
  }, [params.k, params.n]);

  if (invite === undefined) return null;
  if (!profile.name && invite) {
    // Finish joining after onboarding: remember the invite for later.
    void getStore().joinGroup(invite.secret, invite.name);
    return <Redirect href="/welcome" />;
  }
  if (!invite) {
    return (
      <Screen>
        <View style={styles.wrap}>
          <T variant="title" align="center">
            {t.invalidInvite}
          </T>
          <Button label={t.done} onPress={() => router.replace('/')} style={{ marginTop: space.xl }} />
        </View>
      </Screen>
    );
  }
  const id = roomIdFor(invite.secret);
  return (
    <Screen>
      <View style={styles.wrap}>
        <View style={{ alignSelf: 'center', marginBottom: space.xl }}>
          <GroupTile id={id} name={invite.name || '?'} size={72} />
        </View>
        <T variant="caption" tone="muted" align="center">
          {t.joinTitle}
        </T>
        <T variant="display" align="center" style={{ marginTop: space.xs }}>
          {invite.name || '—'}
        </T>
        <Button
          label={t.join}
          size="lg"
          style={{ marginTop: space.xxl }}
          onPress={async () => {
            const session = await getStore().joinGroup(invite.secret, invite.name);
            router.replace({ pathname: '/group/[groupId]', params: { groupId: session.id } });
          }}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ wrap: { flex: 1, justifyContent: 'center', maxWidth: 420, width: '100%', alignSelf: 'center' } });
