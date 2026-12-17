import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeOutDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check } from './icons';
import { T } from './Text';
import { radius, space } from './theme';
import { useTheme } from './ThemeProvider';

export interface ToastOptions {
  /** A button on the toast, e.g. Undo. The toast stays longer when it has one. */
  action?: { label: string; onPress: () => void };
}

type Show = (message: string, options?: ToastOptions) => void;

const Ctx = createContext<Show>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<{ id: number; message: string; action?: ToastOptions['action'] } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback<Show>((message, options) => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ id: Date.now(), message, action: options?.action });
    timer.current = setTimeout(() => setToast(null), options?.action ? 6000 : 2200);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <View pointerEvents="box-none" style={[styles.host, { top: insets.top + space.md }]}>
        {toast ? (
          <Animated.View
            key={toast.id}
            entering={ZoomIn.springify().damping(15)}
            exiting={FadeOutDown.duration(180)}
            accessibilityLiveRegion="polite"
            pointerEvents={toast.action ? 'auto' : 'none'}
            style={[styles.toast, { backgroundColor: c.text }]}
          >
            {toast.action ? null : <Check size={16} color={c.bg} />}
            <T variant="callout" style={{ color: c.bg }}>
              {toast.message}
            </T>
            {toast.action ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={10}
                onPress={() => {
                  toast.action?.onPress();
                  if (timer.current) clearTimeout(timer.current);
                  setToast(null);
                }}
                style={styles.action}
              >
                <T variant="callout" weight={700} style={{ color: c.accentSoft }}>
                  {toast.action.label}
                </T>
              </Pressable>
            ) : null}
          </Animated.View>
        ) : null}
      </View>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 100 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    height: 40,
    borderRadius: radius.pill,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  action: { marginStart: space.sm, paddingHorizontal: space.sm, height: 40, justifyContent: 'center' },
});
