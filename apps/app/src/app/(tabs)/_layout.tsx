import { forwardRef, type ComponentProps, type ComponentRef, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Redirect } from 'expo-router';
import { TabList, TabSlot, TabTrigger, Tabs, type TabTriggerSlotProps } from 'expo-router/ui';
import Animated, { useAnimatedStyle, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BookOpenText, Layers, UserRound } from 'lucide-react-native';
import { useProfile, useQueue } from '../../data/hooks';
import { useT } from '../../lib/i18n';
import { PressableScale } from '../../ui/Pressable';
import { T } from '../../ui/Text';
import { radius, space, springs } from '../../ui/theme';
import { useTheme } from '../../ui/ThemeProvider';

type RNView = ComponentRef<typeof View>;


export default function TabsLayout() {
  const profile = useProfile();
  const t = useT();
  const { queue } = useQueue();
  if (!profile.name) return <Redirect href="/welcome" />;
  return (
    <Tabs>
      <TabSlot style={{ flex: 1 }} />
      <TabList asChild>
        <TabBar>
          <TabTrigger name="index" href="/" asChild>
            <TabButton label={t.tabNotes} icon={(color) => <BookOpenText size={21} color={color} />} />
          </TabTrigger>
          <TabTrigger name="review" href="/review" asChild>
            <TabButton label={t.tabReview} badge={queue.length} icon={(color) => <Layers size={21} color={color} />} />
          </TabTrigger>
          <TabTrigger name="you" href="/you" asChild>
            <TabButton label={t.tabYou} icon={(color) => <UserRound size={21} color={color} />} />
          </TabTrigger>
        </TabBar>
      </TabList>
    </Tabs>
  );
}

const TabBar = forwardRef<RNView, { children?: ReactNode }>(function TabBar({ children, ...rest }, ref) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[styles.barHost, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
      <View
        ref={ref}
        {...rest}
        accessibilityRole="tablist"
        style={[styles.bar, { backgroundColor: c.scheme === 'dark' ? 'rgba(32,32,30,0.92)' : 'rgba(255,255,255,0.92)', borderColor: c.border }]}
      >
        {children}
      </View>
    </View>
  );
});

type TabButtonProps = Omit<TabTriggerSlotProps, 'ref'> & { label: string; icon: (color: string) => ReactNode; badge?: number } & Pick<
    ComponentProps<typeof PressableScale>,
    'ref'
  >;

const TabButton = forwardRef<RNView, TabButtonProps>(function TabButton({ label, icon, badge, isFocused, ...props }, ref) {
  const { c } = useTheme();
  const bg = useAnimatedStyle(() => ({
    opacity: withSpring(isFocused ? 1 : 0, springs.soft),
    transform: [{ scale: withSpring(isFocused ? 1 : 0.7, springs.bounce) }],
  }));
  const color = isFocused ? c.accent : c.muted;
  return (
    <PressableScale ref={ref} {...props} scaleTo={0.92} accessibilityRole="tab" accessibilityState={{ selected: !!isFocused }} accessibilityLabel={label} style={styles.tab}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.tabBg, { backgroundColor: c.accentSoft }, bg]} />
      <View>
        {icon(color)}
        {badge ? (
          <View style={[styles.badge, { backgroundColor: c.accent, borderColor: c.surface }]}>
            <T variant="micro" style={{ color: c.accentText, fontSize: 10, lineHeight: 13 }}>
              {badge > 99 ? '99+' : badge}
            </T>
          </View>
        ) : null}
      </View>
      <T variant="micro" weight={600} style={{ color, marginTop: 2 }}>
        {label}
      </T>
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  barHost: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', paddingHorizontal: space.xl },
  bar: {
    flexDirection: 'row',
    gap: space.xs,
    padding: 6,
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    width: '100%',
    maxWidth: 380,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  tab: { flex: 1, height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: radius.lg },
  tabBg: { borderRadius: radius.lg },
  badge: {
    position: 'absolute',
    top: -6,
    right: -12,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
});
