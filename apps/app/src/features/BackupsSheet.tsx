import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { backupChanges, restoreGroupFromBackup } from '@halaqa/core';
import { useNow, useProfile, useSession } from '../data/hooks';
import { AskError, type ServerBackup } from '../data/store';
import { dateTime, fileSize, relativeTime } from '../lib/format';
import { useT, type Strings } from '../lib/i18n';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { T } from '../ui/Text';
import { useToast } from '../ui/Toast';
import { radius, space } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';

type Load = { state: 'loading' } | { state: 'failed'; why: string } | { state: 'ready'; backups: ServerBackup[] };
/** The copy someone picked, fetched and compared with the group as it is now. */
type Picked = { at: number; snapshot: Uint8Array; notes: number; cards: number };

/** Offline, a slow server and a copy that expired need different advice. */
function reason(e: unknown, t: Strings): string {
  if (e instanceof AskError) return e.code === 'offline' ? t.backupsOffline : e.code === 'gone' ? t.backupGone : t.backupsNoAnswer;
  console.error('[halaqa] server backups', e);
  return t.actionFailed;
}

/** The hourly copies the sync server keeps, for when someone wiped the group. */
export function BackupsSheet({ open, onClose, groupId }: { open: boolean; onClose: () => void; groupId: string }) {
  const t = useT();
  const { c, lang } = useTheme();
  const toast = useToast();
  const profile = useProfile();
  const session = useSession(groupId);
  const now = useNow();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<number | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [problem, setProblem] = useState<{ at: number; text: string } | null>(null);

  useEffect(() => {
    if (!open || !session) return;
    let live = true;
    // Keeps the last list on screen while the fresh one loads.
    session.listBackups().then(
      (backups) => live && setLoad({ state: 'ready', backups }),
      (e: unknown) => live && setLoad({ state: 'failed', why: reason(e, t) }),
    );
    return () => {
      live = false;
    };
  }, [open, session, attempt, t]);

  const close = () => {
    setPicked(null);
    setProblem(null);
    onClose();
  };

  // Restoring changes the group for everyone, so first say what it would change.
  const pick = async (at: number) => {
    if (!session) return;
    setBusy(at);
    setPicked(null);
    setProblem(null);
    try {
      const snapshot = await session.fetchBackup(at);
      const { notes, cards } = backupChanges(session.doc, snapshot);
      if (notes + cards === 0) setProblem({ at, text: t.backupSame });
      else setPicked({ at, snapshot, notes, cards });
    } catch (e) {
      setProblem({ at, text: reason(e, t) });
    } finally {
      setBusy(null);
    }
  };

  const restore = () => {
    if (!session || !picked) return;
    try {
      restoreGroupFromBackup(session.doc, picked.snapshot, { by: profile.id, byName: profile.name });
      close();
      toast(t.backupRestored);
    } catch (e) {
      setProblem({ at: picked.at, text: reason(e, t) });
      setPicked(null);
    }
  };

  return (
    <Sheet open={open} onClose={close} title={t.serverBackups}>
      <T tone="muted" style={{ marginBottom: space.md }}>
        {t.serverBackupsHint}
      </T>
      {load.state === 'loading' ? (
        <ActivityIndicator color={c.accent} style={{ marginVertical: space.xl }} />
      ) : load.state === 'failed' ? (
        <View style={{ gap: space.md }}>
          <T tone="warn" accessibilityRole="alert">
            {load.why}
          </T>
          <Button
            label={t.retry}
            kind="secondary"
            onPress={() => {
              setLoad({ state: 'loading' });
              setAttempt((n) => n + 1);
            }}
          />
        </View>
      ) : load.backups.length === 0 ? (
        <T tone="muted">{t.noBackups}</T>
      ) : (
        <View style={{ gap: space.sm }}>
          {load.backups.map((b) => (
            <View key={b.at} style={[styles.item, { backgroundColor: c.surface, borderColor: c.border }]}>
              <View style={styles.row}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T variant="callout" weight={600}>
                    {dateTime(b.at, lang, now)}
                  </T>
                  <T variant="caption" tone="faint">
                    {relativeTime(b.at, lang, now)} · {fileSize(b.bytes, lang)}
                  </T>
                </View>
                {picked?.at === b.at ? null : (
                  <Button label={t.restoreNote} kind="secondary" loading={busy === b.at} disabled={busy !== null} onPress={() => void pick(b.at)} />
                )}
              </View>
              {picked?.at === b.at ? (
                <View style={{ marginTop: space.sm }} accessibilityLiveRegion="polite">
                  <T variant="caption" tone="muted">
                    {t.backupConfirm(picked.notes, picked.cards)}
                  </T>
                  <View style={styles.confirm}>
                    <Button label={t.cancel} kind="secondary" style={{ flex: 1 }} onPress={() => setPicked(null)} />
                    <Button label={t.restoreNote} style={{ flex: 1 }} onPress={restore} />
                  </View>
                </View>
              ) : null}
              {problem?.at === b.at ? (
                <T variant="caption" tone="warn" accessibilityRole="alert" style={{ marginTop: space.sm }}>
                  {problem.text}
                </T>
              ) : null}
            </View>
          ))}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  item: { padding: space.md, paddingStart: space.lg, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  confirm: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
});
