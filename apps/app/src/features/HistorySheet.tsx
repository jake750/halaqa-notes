import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { History, RotateCcw } from '../ui/icons';
import { listVersions, restoreVersion, saveVersion, versionPreview } from '@halaqa/core';
import { useNow, useProfile, useSession, useVersions } from '../data/hooks';
import { useT, type Strings } from '../lib/i18n';
import { dateTime, relativeTime } from '../lib/format';
import { Button } from '../ui/Button';
import { PressableScale } from '../ui/Pressable';
import { Sheet } from '../ui/Sheet';
import { T } from '../ui/Text';
import { radius, space } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';
import { useToast } from '../ui/Toast';

/** A long-lived note collects hundreds of versions; show this many at a time. */
const PAGE = 30;
/** A few lines tell a version apart from the others; the rest is a tap away. */
const PREVIEW_LINES = 12;

/** Would it be cut on a phone? About 45 letters fit on a line there. */
const isLong = (text: string) => text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 45)), 0) > PREVIEW_LINES;

/** Labels are stored in English in the shared document and worded here. */
function labelText(label: string, t: Strings): string {
  return label === 'Before restore' ? t.beforeRestore : label === 'Offline edits' ? t.offlineEdits : label;
}

export function HistorySheet({ open, onClose, groupId, noteId }: { open: boolean; onClose: () => void; groupId: string; noteId: string }) {
  const t = useT();
  const { c, lang } = useTheme();
  const toast = useToast();
  const versions = useVersions(groupId, noteId);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  /** The opened version is shown to its end, not only its first lines. */
  const [whole, setWhole] = useState(false);
  const session = useSession(groupId);
  const profile = useProfile();
  const now = useNow();
  const hidden = versions.length - limit;

  /** The text of the opened version, or null when it can't be rebuilt. */
  const preview = useMemo(() => {
    if (!selected || !session) return '';
    try {
      const v = listVersions(session.doc, noteId).find((x) => x.id === selected);
      return v ? versionPreview(session.doc, v) : null;
    } catch (e) {
      console.error('[halaqa] could not open a version', e);
      return null;
    }
  }, [selected, session, noteId]);

  const close = () => {
    setSelected(null);
    setConfirm(false);
    setLimit(PAGE);
    onClose();
  };

  const restore = (id: string) => {
    const full = session && listVersions(session.doc, noteId).find((x) => x.id === id);
    if (!session || !full) return;
    try {
      const changed = restoreVersion(session.doc, full, { by: profile.id, byName: profile.name });
      close();
      if (changed) toast(t.restored);
      else toast(t.nothingChanged, { tone: 'plain' });
    } catch (e) {
      console.error('[halaqa] could not restore a version', e);
      toast(t.versionGone, { tone: 'error' });
    }
  };

  return (
    <Sheet open={open} onClose={close} title={t.historyTitle}>
      <Button
        label={t.saveVersion}
        kind="secondary"
        icon={<History size={17} color={c.text} />}
        onPress={() => {
          if (!session) return;
          const v = saveVersion(session.doc, { noteId, by: profile.id, byName: profile.name });
          if (v) toast(t.versionSaved);
          else toast(t.nothingChanged, { tone: 'plain' });
        }}
      />
      {versions.length === 0 ? (
        <T tone="muted" style={{ marginTop: space.lg }}>
          {t.historyEmpty}
        </T>
      ) : (
        <View style={{ gap: space.sm, marginTop: space.lg }}>
          {versions.slice(0, limit).map((v) => {
            const isSel = v.id === selected;
            const label = labelText(v.label, t);
            return (
              <View key={v.id}>
                <PressableScale
                  scaleTo={0.98}
                  onPress={() => {
                    setConfirm(false);
                    setWhole(false);
                    setSelected(isSel ? null : v.id);
                  }}
                  accessibilityState={{ expanded: isSel }}
                  accessibilityLabel={[dateTime(v.at, lang, now), v.byName, label, t.words(v.words)].filter(Boolean).join('. ')}
                  style={[styles.item, { backgroundColor: isSel ? c.accentSoft : c.surface, borderColor: isSel ? c.accent : c.border }]}
                >
                  <View style={styles.itemTop}>
                    <T variant="callout" weight={600} style={{ flexShrink: 1 }}>
                      {dateTime(v.at, lang, now)}
                    </T>
                    <T variant="caption" tone="muted">
                      {t.words(v.words)}
                    </T>
                  </View>
                  <T variant="caption" tone="muted" numberOfLines={1}>
                    {[v.byName, label, relativeTime(v.at, lang, now)].filter(Boolean).join(' · ')}
                  </T>
                </PressableScale>
                {isSel ? (
                  <Animated.View entering={FadeIn.duration(200)} style={[styles.preview, { backgroundColor: c.sunken, borderColor: c.border }]}>
                    <T variant="caption" tone={preview === null ? 'warn' : 'text'} selectable style={{ lineHeight: 20 }} numberOfLines={whole ? undefined : PREVIEW_LINES}>
                      {preview === null ? t.versionGone : preview || '—'}
                    </T>
                    {preview && isLong(preview) ? (
                      <Button label={whole ? t.showLess : t.showAll} kind="ghost" style={{ alignSelf: 'flex-start', paddingHorizontal: 0 }} onPress={() => setWhole(!whole)} />
                    ) : null}
                    {preview === null ? null : confirm ? (
                      <View style={{ marginTop: space.md }}>
                        <T variant="caption" tone="muted" style={{ marginBottom: space.sm }}>
                          {t.restoreConfirm}
                        </T>
                        <View style={styles.row}>
                          <Button label={t.cancel} kind="secondary" style={{ flex: 1 }} onPress={() => setConfirm(false)} />
                          <Button label={t.restoreNote} style={{ flex: 1 }} onPress={() => restore(v.id)} />
                        </View>
                      </View>
                    ) : (
                      <Button
                        label={t.restore}
                        kind="ghost"
                        icon={<RotateCcw size={16} color={c.accent} />}
                        style={{ marginTop: space.sm, alignSelf: 'flex-start', paddingHorizontal: 0 }}
                        onPress={() => setConfirm(true)}
                      />
                    )}
                  </Animated.View>
                ) : null}
              </View>
            );
          })}
          {hidden > 0 ? <Button label={t.olderVersions(Math.min(PAGE, hidden))} kind="ghost" onPress={() => setLimit((n) => n + PAGE)} /> : null}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  item: { padding: space.md, borderRadius: radius.md, borderWidth: 1 },
  itemTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
  preview: { marginTop: space.xs, padding: space.md, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', gap: space.sm },
});
