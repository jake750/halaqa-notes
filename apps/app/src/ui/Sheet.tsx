import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { T } from './Text';
import { radius, space, springs } from './theme';
import { useTheme } from './ThemeProvider';

interface Props {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  /** taller sheets scroll their content */
  scroll?: boolean;
}

/**
 * Bottom sheet on phones, centred dialog on wide screens. Opens with an overshooting
 * spring, closes faster with a damped one, and keeps the backdrop + Esc + back button
 * as ways out.
 */
export function Sheet({ open, onClose, title, children, scroll }: Props) {
  const { c } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = width >= 720;
  const [mounted, setMounted] = useState(open);
  const progress = useSharedValue(0);

  // Mount as soon as it opens (derived state), unmount after the close animation.
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open) {
      progress.set(withSpring(1, springs.bounce));
    } else {
      progress.set(
        withTiming(0, { duration: 200 }, (done) => {
          if (done) runOnJS(setMounted)(false);
        }),
      );
    }
  }, [open, progress]);

  useEffect(() => {
    if (!open || Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const backdrop = useAnimatedStyle(() => ({ opacity: Math.min(1, progress.value) }));
  const panel = useAnimatedStyle(() =>
    wide
      ? { opacity: Math.min(1, progress.value * 1.5), transform: [{ scale: 0.92 + 0.08 * progress.value }] }
      : { transform: [{ translateY: (1 - progress.value) * 420 }] },
  );

  if (!mounted) return null;
  const Body = scroll ? ScrollView : View;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={StyleSheet.absoluteFill}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }, backdrop]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
        </Animated.View>
        <View style={[styles.host, wide ? styles.hostWide : null]} pointerEvents="box-none">
          <Animated.View
            accessibilityViewIsModal
            style={[
              styles.panel,
              {
                backgroundColor: c.bg,
                borderColor: c.border,
                paddingBottom: (wide ? space.xl : Math.max(insets.bottom, space.lg)) + space.sm,
                maxHeight: wide ? '86%' : '92%',
              },
              wide ? styles.panelWide : null,
              panel,
            ]}
          >
            {!wide ? <View style={[styles.grabber, { backgroundColor: c.border }]} /> : null}
            {title ? (
              <T variant="heading" style={styles.title} accessibilityRole="header">
                {title}
              </T>
            ) : null}
            <Body {...(scroll ? { contentContainerStyle: { paddingBottom: space.sm }, keyboardShouldPersistTaps: 'handled' as const } : {})}>
              {children}
            </Body>
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  host: { flex: 1, justifyContent: 'flex-end' },
  hostWide: { justifyContent: 'center', alignItems: 'center', padding: space.xl },
  panel: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.xl,
    paddingTop: space.sm,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 10 },
    elevation: 16,
  },
  panelWide: { width: 520, borderRadius: radius.xl, paddingTop: space.xl },
  grabber: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, marginBottom: space.md },
  title: { marginBottom: space.md },
});
