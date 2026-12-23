import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeOutDown, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, TriangleAlert } from './icons';
import { PressableScale } from './Pressable';
import { T } from './Text';
import { radius, space } from './theme';
import { useTheme } from './ThemeProvider';

export interface ToastOptions {
  /** A button on the toast, e.g. Undo. The toast stays longer when it has one. */
  action?: { label: string; onPress: () => void };
  /** What kind of news it is: something done (a check), a problem, or neither. */
  tone?: 'done' | 'error' | 'plain';
}

interface ToastData extends ToastOptions {
  id: number;
  message: string;
}

type Show = (message: string, options?: ToastOptions) => void;

interface Hosts {
  toast: ToastData | null;
  dismiss: () => void;
  /** The place that shows the toast now: the last one registered. */
  active: number;
  register: (id: number) => () => void;
}

const ShowCtx = createContext<Show>(() => {});
const HostsCtx = createContext<Hosts | null>(null);

let nextId = 1;

/** Long enough to read: a base time plus some for each word, longer when there is a button to reach. */
function duration(message: string, options?: ToastOptions): number {
  const reading = 1600 + message.length * 45;
  return Math.min(9000, Math.max(options?.action ? 6000 : 2200, reading));
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastData | null>(null);
  const [hosts, setHosts] = useState<number[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismiss = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setToast(null);
  }, []);
  const show = useCallback<Show>((message, options) => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ id: nextId++, message, ...options });
    timer.current = setTimeout(() => setToast(null), duration(message, options));
  }, []);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const register = useCallback((id: number) => {
    setHosts((list) => [...list, id]);
    return () => setHosts((list) => list.filter((x) => x !== id));
  }, []);

  const value = useMemo<Hosts>(() => ({ toast, dismiss, active: hosts[hosts.length - 1] ?? 0, register }), [toast, dismiss, hosts, register]);
  return (
    <ShowCtx.Provider value={show}>
      <HostsCtx.Provider value={value}>
        {children}
        <ToastHost />
      </HostsCtx.Provider>
    </ShowCtx.Provider>
  );
}

/**
 * Where toasts are drawn. A sheet is its own window above the app, so it brings a host of
 * its own; the newest open host shows the toast and the others stay quiet.
 */
export function ToastHost({ open = true }: { open?: boolean }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const ctx = useContext(HostsCtx);
  const [id] = useState(() => nextId++);
  const register = ctx?.register;
  useEffect(() => (open && register ? register(id) : undefined), [open, register, id]);
  const toast = ctx && ctx.active === id ? ctx.toast : null;
  const error = toast?.tone === 'error';
  return (
    <View pointerEvents="box-none" accessibilityLiveRegion="polite" style={[styles.host, { top: insets.top + space.md }]}>
      {toast ? (
        <Animated.View
          key={toast.id}
          entering={ZoomIn.springify().damping(15)}
          exiting={FadeOutDown.duration(180)}
          pointerEvents={toast.action ? 'auto' : 'none'}
          style={[styles.toast, { backgroundColor: c.text }]}
        >
          {error ? <TriangleAlert size={16} color={c.bg} /> : toast.action || toast.tone === 'plain' ? null : <Check size={16} color={c.bg} />}
          <T variant="callout" style={{ color: c.bg, flexShrink: 1 }}>
            {toast.message}
          </T>
          {toast.action ? (
            <PressableScale
              hitSlop={10}
              accessibilityLabel={toast.action.label}
              onPress={() => {
                toast.action?.onPress();
                ctx?.dismiss();
              }}
              style={styles.action}
            >
              <T variant="callout" weight={700} style={{ color: c.accentSoft }}>
                {toast.action.label}
              </T>
            </PressableScale>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

export const useToast = () => useContext(ShowCtx);

const styles = StyleSheet.create({
  host: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center', zIndex: 100 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: 9,
    minHeight: 40,
    maxWidth: 520,
    borderRadius: radius.lg,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  action: { marginStart: space.sm, paddingHorizontal: space.sm, minHeight: 32, justifyContent: 'center' },
});
