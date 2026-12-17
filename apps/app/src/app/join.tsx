import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { roomIdFor, type Invite } from '@halaqa/core';
import { useProfile } from '../data/hooks';
import { getStore } from '../data/store';
import { inviteFromRoute, scrubLocationHash } from '../lib/invite';
import { useT } from '../lib/i18n';
import { Button } from '../ui/Button';
import { GroupTile } from '../ui/GroupTile';
import { Screen } from '../ui/Screen';
import { T } from '../ui/Text';
import { space } from '../ui/theme';

/** Opens invite links: https://…/join#k=SECRET&n=NAME on the web and as an Android App Link. */
export default function Join() {
  const t = useT();
  const params = useLocalSearchParams();
  const profile = useProfile();
  const [invite] = useState<Invite | null>(() =>
    inviteFromRoute(params, Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.href : undefined),
  );
  const [busy, setBusy] = useState(false);
  const needsName = !profile.name && invite !== null;

  useEffect(() => {
    if (Platform.OS === 'web') scrubLocationHash();
  }, []);

  useEffect(() => {
    // Not onboarded yet: ask for a name first; welcome finishes the join and opens the group.
    if (!needsName || !invite) return;
    getStore().pendingInvite = invite;
    router.replace('/welcome');
  }, [needsName, invite]);

  if (needsName) return <Screen>{null}</Screen>;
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
          loading={busy}
          style={{ marginTop: space.xxl }}
          onPress={async () => {
            setBusy(true);
            const session = await getStore().joinGroup(invite.secret, invite.name);
            router.replace({ pathname: '/group/[groupId]', params: { groupId: session.id } });
          }}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ wrap: { flex: 1, justifyContent: 'center', maxWidth: 420, width: '100%', alignSelf: 'center' } });
