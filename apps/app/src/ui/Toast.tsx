import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeOutDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check } from 'lucide-react-native';
import { T } from './Text';
import { radius, space } from './theme';
import { useTheme } from './ThemeProvider';

const Ctx = createContext<(message: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((message: string) => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ id: Date.now(), message });
    timer.current = setTimeout(() => setToast(null), 2200);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <View pointerEvents="none" style={[styles.host, { top: insets.top + space.md }]}>
        {toast ? (
          <Animated.View
            key={toast.id}
            entering={ZoomIn.springify().damping(15)}
            exiting={FadeOutDown.duration(180)}
            accessibilityLiveRegion="polite"
            style={[styles.toast, { backgroundColor: c.text }]}
          >
            <Check size={16} color={c.bg} />
            <T variant="callout" style={{ color: c.bg }}>
              {toast.message}
            </T>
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
});
