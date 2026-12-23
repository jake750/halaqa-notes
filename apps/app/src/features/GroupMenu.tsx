import { useState } from 'react';
import { Platform, Share, StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { inviteUrl, renameGroup } from '@halaqa/core';
import { ArchiveRestore, Copy, LogOut, Share2, Trash2 } from '../ui/icons';
import { useMembers, useNotes, useSession, useSync } from '../data/hooks';
import { getStore } from '../data/store';
import { WEB_BASE } from '../lib/config';
import { useT } from '../lib/i18n';
import { Button } from '../ui/Button';
import { useInputStyle } from '../ui/Field';
import { Sheet } from '../ui/Sheet';
import { T } from '../ui/Text';
import { useToast } from '../ui/Toast';
import { useAction } from '../ui/useAction';
import { radius, space } from '../ui/theme';
import { useTheme } from '../ui/ThemeProvider';

export function InviteSheet({ open, onClose, secret, name }: { open: boolean; onClose: () => void; secret: string; name: string }) {
  const t = useT();
  const { c } = useTheme();
  const toast = useToast();
  const [, run] = useAction();
  const url = inviteUrl(WEB_BASE, { secret, name });
  const copy = () =>
    run(async () => {
      await Clipboard.setStringAsync(url);
      toast(t.copied);
    });
  return (
    <Sheet open={open} onClose={onClose} title={t.inviteTitle}>
      <T tone="muted">{t.inviteBody}</T>
      <View style={[styles.link, { backgroundColor: c.sunken, borderColor: c.border }]}>
        <T variant="caption" numberOfLines={2} selectable align="left" style={{ fontFamily: Platform.select({ web: 'ui-monospace, monospace', default: 'monospace' }), writingDirection: 'ltr' }}>
          {url}
        </T>
      </View>
      <View style={styles.row}>
        <Button label={t.copyLink} kind="secondary" style={styles.half} icon={<Copy size={17} color={c.text} />} onPress={copy} />
        <Button
          label={t.share}
          style={styles.half}
          icon={<Share2 size={17} color={c.accentText} />}
          onPress={() => {
            // Browsers without a share menu copy the link instead. Closing the menu is not an error.
            if (Platform.OS === 'web' && !(navigator as Navigator & { share?: unknown }).share) copy();
            else void Share.share({ message: `${name}: ${url}` }).catch(() => {});
          }}
        />
      </View>
    </Sheet>
  );
}

/** Rename, trash, backups and leaving. */
export function GroupMenu({ open, onClose, groupId, name, onTrash, onBackups }: { open: boolean; onClose: () => void; groupId: string; name: string; onTrash: () => void; onBackups: () => void }) {
  const t = useT();
  const { c } = useTheme();
  const trashed = useNotes(groupId, true).length;
  const [confirm, setConfirm] = useState(false);
  const close = () => {
    setConfirm(false);
    onClose();
  };
  return (
    <Sheet open={open} onClose={close} title={t.more}>
      {/* Starts from the current name each time it opens, and when a classmate renames the group meanwhile. */}
      <RenameField key={`${open}:${name}`} groupId={groupId} name={name} onDone={close} />
      <View style={styles.actions}>
        <Button
          label={t.trashCount(trashed)}
          kind="secondary"
          icon={<Trash2 size={17} color={c.text} />}
          onPress={() => {
            close();
            onTrash();
          }}
        />
        <Button
          label={t.serverBackups}
          kind="secondary"
          icon={<ArchiveRestore size={17} color={c.text} />}
          onPress={() => {
            close();
            onBackups();
          }}
        />
      </View>
      {confirm ? (
        <LeaveConfirm groupId={groupId} onCancel={() => setConfirm(false)} onLeave={close} />
      ) : (
        <Button label={t.leaveGroup} kind="danger" icon={<LogOut size={17} color={c.danger} />} onPress={() => setConfirm(true)} />
      )}
    </Sheet>
  );
}

function RenameField({ groupId, name, onDone }: { groupId: string; name: string; onDone: () => void }) {
  const t = useT();
  const input = useInputStyle();
  const toast = useToast();
  const session = useSession(groupId);
  const [value, setValue] = useState(name);
  const rename = () => {
    // An empty name is not a name: put the old one back.
    if (!value.trim()) setValue(name);
    else if (session && value.trim() !== name && renameGroup(session.doc, value.trim())) toast(t.renamed);
  };
  return (
    <>
      <T variant="caption" tone="muted" style={{ marginBottom: space.sm }}>
        {t.groupName}
      </T>
      <TextInput
        value={value}
        onChangeText={setValue}
        onBlur={rename}
        onSubmitEditing={() => {
          rename();
          onDone();
        }}
        returnKeyType="done"
        autoComplete="off"
        maxLength={60}
        style={input}
        accessibilityLabel={t.groupName}
      />
    </>
  );
}

/** Says what leaving really costs here: edits only this device has, or notes nobody else can open. */
function LeaveConfirm({ groupId, onCancel, onLeave }: { groupId: string; onCancel: () => void; onLeave: () => void }) {
  const t = useT();
  const toast = useToast();
  const members = useMembers(groupId).length;
  const { unsynced } = useSync(groupId);
  return (
    <Animated.View entering={FadeInDown.springify().damping(18)} accessibilityLiveRegion="polite">
      <T tone="muted">{t.leaveConfirm}</T>
      {unsynced ? (
        <T variant="callout" tone="danger" style={{ marginTop: space.sm }}>
          {t.leaveUnsynced}
        </T>
      ) : null}
      {members <= 1 ? (
        <T variant="callout" tone="danger" style={{ marginTop: space.sm }}>
          {t.leaveAlone}
        </T>
      ) : null}
      <View style={styles.row}>
        <Button label={t.cancel} kind="secondary" style={styles.half} onPress={onCancel} />
        <Button
          label={t.leaveGroup}
          kind="danger"
          style={styles.half}
          onPress={() => {
            onLeave();
            router.dismissTo('/');
            getStore()
              .leaveGroup(groupId)
              .then(
                () => toast(t.leftGroup),
                (e: unknown) => {
                  console.error('[halaqa] could not leave the group cleanly', e);
                  toast(t.actionFailed, { tone: 'error' });
                },
              );
          }}
        />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  link: { marginTop: space.lg, padding: space.md, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', gap: space.sm, marginTop: space.lg },
  half: { flex: 1 },
  actions: { gap: space.sm, marginVertical: space.xl },
});
