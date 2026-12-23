import { useEffect, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useT } from '../lib/i18n';
import { X } from './icons';
import { PressableScale } from './Pressable';
import { T } from './Text';
import { radius, space, springs } from './theme';
import { useTheme } from './ThemeProvider';
import { ToastHost } from './Toast';

interface Props {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}

/** Pulled down this far (or flicked), a sheet closes; less than that, it springs back. */
const CLOSE_AT = 96;
const FLICK = 0.9;

/**
 * Bottom sheet on phones, centred dialog on wide screens. Opens with a spring and closes
 * faster. Ways out: the close button, the backdrop, dragging the top edge down, Esc and the
 * back button. Long content scrolls inside it, at any font size.
 */
export function Sheet({ open, onClose, title, children }: Props) {
  const { c, rtl } = useTheme();
  const t = useT();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = width >= 720;
  const [mounted, setMounted] = useState(open);
  const progress = useSharedValue(0);
  const drag = useSharedValue(0);

  // Mount as soon as it opens (derived state), unmount after the close animation.
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open) {
      drag.set(0);
      progress.set(withSpring(1, springs.sheet));
    } else {
      progress.set(
        withTiming(0, { duration: 200 }, (done) => {
          if (done) runOnJS(setMounted)(false);
        }),
      );
    }
  }, [open, progress, drag]);

  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  // React Native's own responder: the gesture library would add 50 KB to the web app for this.
  // eslint-disable-next-line react-hooks/refs -- read when the finger lifts, never while rendering
  const [pull] = useState(() => {
    const back = () => drag.set(withSpring(0, springs.sheet));
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => g.dy > 6 && g.dy > Math.abs(g.dx),
      onPanResponderMove: (_, g) => drag.set(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => (g.dy > CLOSE_AT || g.vy > FLICK ? close.current() : back()),
      onPanResponderTerminate: back,
    });
  });

  const backdrop = useAnimatedStyle(() => ({ opacity: Math.min(1, progress.value) }));
  const panel = useAnimatedStyle(() =>
    wide
      ? { opacity: Math.min(1, progress.value * 1.5), transform: [{ scale: 0.92 + 0.08 * progress.value }] }
      : { transform: [{ translateY: (1 - progress.value) * height * 0.92 + drag.value }] },
  );

  if (!mounted) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      {/* A modal is a separate window on Android: the reading direction starts again here. */}
      <View style={[styles.fill, { direction: rtl ? 'rtl' : 'ltr' }]}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={StyleSheet.absoluteFill}>
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }, backdrop]}>
            {/* The close button below says the same thing to a screen reader, so this one stays out of its way. */}
            <Pressable style={StyleSheet.absoluteFill} onPress={onClose} aria-hidden importantForAccessibility="no" tabIndex={-1} />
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
              {/* Fills the gap the opening spring would show under the sheet when it overshoots. */}
              {!wide ? <View style={[styles.skirt, { backgroundColor: c.bg }]} /> : null}
              <View style={[styles.head, wide ? null : styles.pull]} {...(wide ? null : pull.panHandlers)}>
                {!wide ? <View style={[styles.grabber, { backgroundColor: c.border }]} /> : null}
                <View style={styles.titleRow}>
                  <T variant="heading" style={styles.title} accessibilityRole="header" numberOfLines={2}>
                    {title ?? ''}
                  </T>
                  <PressableScale accessibilityLabel={t.close} hitSlop={8} onPress={onClose} style={[styles.close, { backgroundColor: c.sunken }]}>
                    <X size={17} color={c.muted} />
                  </PressableScale>
                </View>
              </View>
              <ScrollView style={styles.body} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                {children}
              </ScrollView>
            </Animated.View>
          </View>
        </KeyboardAvoidingView>
        <ToastHost open={open} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // On the web, keeps the browser from scrolling the page with the same finger.
  pull: { touchAction: 'none' } as object,
  host: { flex: 1, justifyContent: 'flex-end' },
  hostWide: { justifyContent: 'center', alignItems: 'center', padding: space.xl },
  panel: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 10 },
    elevation: 16,
  },
  panelWide: { width: 520, maxWidth: '100%', borderRadius: radius.xl, paddingTop: space.lg },
  skirt: { position: 'absolute', left: 0, right: 0, bottom: -80, height: 81 },
  head: { paddingHorizontal: space.xl, paddingBottom: space.md },
  grabber: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, marginBottom: space.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 34 },
  title: { flex: 1, minWidth: 0 },
  close: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  body: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: space.xl, paddingTop: 2, paddingBottom: space.sm },
});
