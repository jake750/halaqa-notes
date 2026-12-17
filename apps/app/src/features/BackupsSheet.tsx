import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { restoreGroupFromBackup } from '@halaqa/core';
import { useProfile, useSession } from '../data/hooks';
import type { ServerBackup } from '../data/store';
import { relativeTime } from '../lib/format';
import { useT } from '../lib/i18n';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { T } from '../ui/Text';
import { useToast } from '../ui/Toast';
import { radius, space } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';

type Load = { state: 'loading' } | { state: 'offline' } | { state: 'ready'; backups: ServerBackup[] };

function formatBytes(n: number): string {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** The hourly copies the sync server keeps, for when someone wiped the group. */
export function BackupsSheet({ open, onClose, groupId }: { open: boolean; onClose: () => void; groupId: string }) {
  const t = useT();
  const { c, lang } = useTheme();
  const toast = useToast();
  const profile = useProfile();
  const session = useSession(groupId);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    if (!open || !session) return;
    let live = true;
    // Keeps the last list on screen while the fresh one loads.
    session.listBackups().then(
      (backups) => live && setLoad({ state: 'ready', backups }),
      () => live && setLoad({ state: 'offline' }),
    );
    return () => {
      live = false;
    };
  }, [open, session]);

  const restore = async (at: number) => {
    if (!session) return;
    setBusy(at);
    try {
      const snap = await session.fetchBackup(at);
      restoreGroupFromBackup(session.doc, snap, { by: profile.id, byName: profile.name });
      toast(t.backupRestored);
      onClose();
    } catch {
      setLoad({ state: 'offline' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={t.serverBackups} scroll>
      <T tone="muted" style={{ marginBottom: space.md }}>
        {t.serverBackupsHint}
      </T>
      {load.state === 'loading' ? (
        <ActivityIndicator color={c.accent} style={{ marginVertical: space.xl }} />
      ) : load.state === 'offline' ? (
        <T tone="warn">{t.backupsOffline}</T>
      ) : load.backups.length === 0 ? (
        <T tone="faint">{t.noBackups}</T>
      ) : (
        <View style={{ gap: space.sm }}>
          {load.backups.map((b) => (
            <View key={b.at} style={[styles.row, { backgroundColor: c.surface, borderColor: c.border }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <T variant="callout" weight={600}>
                  {new Date(b.at).toLocaleString(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium', timeStyle: 'short' })}
                </T>
                <T variant="caption" tone="faint">
                  {relativeTime(b.at, lang)} · {formatBytes(b.bytes)}
                </T>
              </View>
              <Button label={t.restoreNote} kind="secondary" loading={busy === b.at} disabled={busy !== null} onPress={() => void restore(b.at)} />
            </View>
          ))}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    paddingStart: space.lg,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
