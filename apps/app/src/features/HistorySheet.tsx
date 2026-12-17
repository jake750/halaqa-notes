import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { History, RotateCcw } from 'lucide-react-native';
import { listVersions, restoreVersion, saveVersion, versionText } from '@halaqa/core';
import { useVersions } from '../data/hooks';
import { getStore } from '../data/store';
import { useT } from '../lib/i18n';
import { dateTime } from '../lib/format';
import { Button } from '../ui/Button';
import { PressableScale } from '../ui/Pressable';
import { Sheet } from '../ui/Sheet';
import { T } from '../ui/Text';
import { radius, space, STAGGER_MS } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';
import { useToast } from '../ui/Toast';

export function HistorySheet({ open, onClose, groupId, noteId }: { open: boolean; onClose: () => void; groupId: string; noteId: string }) {
  const t = useT();
  const { c, lang } = useTheme();
  const toast = useToast();
  const versions = useVersions(groupId, noteId);
  const [selected, setSelected] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const session = getStore().session(groupId);

  const preview = useMemo(() => {
    if (!selected || !session) return '';
    const v = listVersions(session.doc, noteId).find((x) => x.id === selected);
    return v ? versionText(session.doc, v) : '';
  }, [selected, session, noteId]);

  const close = () => {
    setSelected(null);
    setConfirm(false);
    onClose();
  };

  return (
    <Sheet open={open} onClose={close} title={t.historyTitle} scroll>
      <Button
        label={t.saveVersion}
        kind="secondary"
        icon={<History size={17} color={c.text} />}
        onPress={() => {
          if (!session) return;
          const p = getStore().profile;
          const v = saveVersion(session.doc, { noteId, by: p.id, byName: p.name });
          if (v) toast(t.saveVersion.replace(/ now| الآن/, ''));
        }}
      />
      {versions.length === 0 ? (
        <T tone="muted" style={{ marginTop: space.lg }}>
          {t.historyEmpty}
        </T>
      ) : (
        <View style={{ gap: space.sm, marginTop: space.lg }}>
          {versions.map((v, i) => {
            const isSel = v.id === selected;
            return (
              <Animated.View key={v.id} entering={FadeInDown.springify().damping(18).delay(Math.min(i, 8) * STAGGER_MS)}>
                <PressableScale
                  scaleTo={0.98}
                  onPress={() => {
                    setConfirm(false);
                    setSelected(isSel ? null : v.id);
                  }}
                  accessibilityState={{ expanded: isSel }}
                  style={[styles.item, { backgroundColor: isSel ? c.accentSoft : c.surface, borderColor: isSel ? c.accent : c.border }]}
                >
                  <View style={styles.itemTop}>
                    <T variant="callout" weight={600}>
                      {dateTime(v.at, lang)}
                    </T>
                    <T variant="caption" tone="muted">
                      {t.words(v.words)}
                    </T>
                  </View>
                  <T variant="caption" tone="muted">
                    {v.byName}
                    {v.label ? ` · ${v.label === 'Before restore' ? t.beforeRestore : v.label}` : ''}
                  </T>
                </PressableScale>
                {isSel ? (
                  <Animated.View entering={FadeIn.duration(200)} style={[styles.preview, { backgroundColor: c.sunken, borderColor: c.border }]}>
                    <T variant="caption" style={{ lineHeight: 20 }} numberOfLines={14}>
                      {preview || '—'}
                    </T>
                    {confirm ? (
                      <View style={{ marginTop: space.md }}>
                        <T variant="caption" tone="muted" style={{ marginBottom: space.sm }}>
                          {t.restoreConfirm}
                        </T>
                        <View style={styles.row}>
                          <Button label={t.cancel} kind="secondary" style={{ flex: 1 }} onPress={() => setConfirm(false)} />
                          <Button
                            label={t.restore}
                            style={{ flex: 1 }}
                            onPress={() => {
                              if (!session) return;
                              const full = listVersions(session.doc, noteId).find((x) => x.id === v.id);
                              if (!full) return;
                              const p = getStore().profile;
                              restoreVersion(session.doc, full, { by: p.id, byName: p.name });
                              toast(t.restored);
                              close();
                            }}
                          />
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
              </Animated.View>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  item: { padding: space.md, borderRadius: radius.md, borderWidth: 1 },
  itemTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  preview: { marginTop: space.xs, padding: space.md, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', gap: space.sm },
});
