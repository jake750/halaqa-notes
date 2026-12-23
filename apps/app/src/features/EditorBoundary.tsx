import { Component, type ErrorInfo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { reloadAppAsync } from 'expo';
import { useT } from '../lib/i18n';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { space } from '../ui/theme';

/**
 * The editor is the only part of the web app that downloads later, so it is the only part a
 * lost connection can break. Keep that inside the note screen: the top bar, the cards and the
 * way back still work.
 */
export class EditorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[halaqa] the editor failed', error, info.componentStack);
  }

  render() {
    return this.state.failed ? <EditorFailed /> : this.props.children;
  }
}

function EditorFailed() {
  const t = useT();
  return (
    <View style={styles.wrap}>
      <EmptyState title={t.editorFailed} body={t.editorFailedSub}>
        <Button label={t.reload} onPress={() => void reloadAppAsync('editor failed')} />
      </EmptyState>
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: space.xl, paddingTop: space.lg } });
