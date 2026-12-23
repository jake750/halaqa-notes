import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { Cloud, CloudOff, HardDrive } from './icons';
import { useSync } from '../data/hooks';
import { getStore } from '../data/store';
import { useT } from '../lib/i18n';
import { Button } from './Button';
import { PressableScale } from './Pressable';
import { Sheet } from './Sheet';
import { T } from './Text';
import { radius, space } from './theme';
import { useTheme } from './ThemeProvider';

/**
 * Calm sync status. Offline is not an error in a local-first app, so it is shown in a
 * neutral tone with what it means for your work ("saved on this device"), never red.
 */
export function SyncPill({ groupId, compact }: { groupId?: string; compact?: boolean }) {
  const { c } = useTheme();
  const t = useT();
  const sync = useSync(groupId);
  const [open, setOpen] = useState(false);
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (sync.state === 'connecting') {
      pulse.set(withRepeat(withSequence(withTiming(0.35, { duration: 700 }), withTiming(1, { duration: 700 })), -1));
    } else {
      pulse.set(withTiming(1, { duration: 200 }));
    }
    return () => cancelAnimation(pulse);
  }, [sync.state, pulse]);
  const dotStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  const label = sync.state === 'synced' ? t.syncSynced : sync.state === 'connecting' ? t.syncConnecting : t.syncOffline;
  const dotColor = sync.full ? c.warn : sync.state === 'synced' ? c.accent : sync.state === 'connecting' ? c.faint : c.warn;
  const Icon = sync.state === 'offline' ? (sync.unsynced ? HardDrive : CloudOff) : Cloud;
  // Honest detail: "unsynced" clears only when the server's state vector covers this device's edits.
  const detail = sync.full ? t.syncFull : sync.unsynced ? t.syncUnsynced : sync.state === 'synced' ? t.syncAllOnServer : '';

  return (
    <>
      <PressableScale
        onPress={() => setOpen(true)}
        accessibilityLabel={[label, detail].filter(Boolean).join('. ')}
        hitSlop={8}
        style={[styles.pill, compact ? styles.compact : null, { backgroundColor: c.surface, borderColor: c.border }]}
      >
        {compact && sync.state === 'offline' ? (
          // Without its word the colour alone would have to say "offline".
          <Icon size={16} color={c.warn} />
        ) : (
          <Animated.View style={[styles.dot, { backgroundColor: dotColor }, dotStyle]} />
        )}
        {sync.unsynced && sync.state === 'synced' ? <View style={[styles.unsynced, { borderColor: c.warn }]} /> : null}
        {!compact ? (
          <Animated.View key={label} entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)}>
            <T variant="caption" tone="muted">
              {label}
            </T>
          </Animated.View>
        ) : null}
      </PressableScale>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <View style={styles.sheetRow}>
          <View style={[styles.iconWrap, { backgroundColor: sync.state === 'offline' ? c.warnSoft : c.accentSoft }]}>
            <Icon size={22} color={sync.state === 'offline' ? c.warn : c.accent} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <T tone="muted">{sync.state === 'synced' ? t.syncSyncedLong : sync.state === 'connecting' ? t.syncConnectingLong : t.syncOfflineLong}</T>
            {detail ? (
              <T variant="caption" tone={sync.unsynced || sync.full ? 'warn' : 'faint'} style={{ marginTop: space.sm }}>
                {detail}
              </T>
            ) : null}
          </View>
        </View>
        {sync.state !== 'synced' ? (
          <Button
            label={t.retry}
            kind="secondary"
            style={{ marginTop: space.lg }}
            onPress={() => {
              if (groupId) getStore().session(groupId)?.reconnect();
              else getStore().reconnectAll();
            }}
          />
        ) : null}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  unsynced: { width: 7, height: 7, borderRadius: 4, borderWidth: 1.5, marginStart: -3 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 30,
    paddingHorizontal: 11,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  /** Same size as the round buttons it sits next to. */
  compact: { width: 38, height: 38, paddingHorizontal: 0, justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  sheetRow: { flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' },
  iconWrap: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
