import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { roomIdFor, type Invite } from '@halaqa/core';
import { useProfile, useSession } from '../data/hooks';
import { getStore } from '../data/store';
import { inviteFromRoute, scrubLocationHash } from '../lib/invite';
import { useT } from '../lib/i18n';
import { usePageTitle } from '../lib/usePageTitle';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { GroupTile } from '../ui/GroupTile';
import { Screen } from '../ui/Screen';
import { T } from '../ui/Text';
import { goBack } from '../ui/TopBar';
import { useAction } from '../ui/useAction';
import { space } from '../ui/theme';

/** Opens invite links: https://…/join#k=SECRET&n=NAME on the web and as an Android App Link. */
export default function Join() {
  const t = useT();
  usePageTitle(t.joinTitle);
  const params = useLocalSearchParams();
  const profile = useProfile();
  const [invite] = useState<Invite | null>(() =>
    inviteFromRoute(params, Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.href : undefined),
  );
  const [busy, run] = useAction();
  const id = invite ? roomIdFor(invite.secret) : undefined;
  const member = useSession(id) !== undefined;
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
  if (!invite || !id) {
    return (
      <Screen>
        <View style={styles.wrap}>
          <EmptyState title={t.invalidInvite} body={t.joinBody}>
            <Button label={t.goHome} onPress={() => router.dismissTo('/')} />
          </EmptyState>
        </View>
      </Screen>
    );
  }
  return (
    <Screen>
      <View style={styles.wrap}>
        <View style={{ alignSelf: 'center', marginBottom: space.xl }}>
          <GroupTile id={id} name={invite.name || '?'} size={72} />
        </View>
        <T variant="caption" tone="muted" align="center">
          {t.joinTitle}
        </T>
        <T variant="display" align="center" numberOfLines={3} accessibilityRole="header" style={{ marginTop: space.xs }}>
          {invite.name || t.sharedGroup}
        </T>
        <Button
          label={member ? t.openGroup : t.join}
          size="lg"
          loading={busy}
          style={{ marginTop: space.xxl }}
          onPress={() =>
            run(async () => {
              const session = await getStore().joinGroup(invite.secret, invite.name);
              router.replace({ pathname: '/group/[groupId]', params: { groupId: session.id } });
            })
          }
        />
        <Button label={t.cancel} kind="ghost" onPress={() => goBack()} style={{ marginTop: space.sm }} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ wrap: { flex: 1, justifyContent: 'center', maxWidth: 420, width: '100%', alignSelf: 'center' } });
