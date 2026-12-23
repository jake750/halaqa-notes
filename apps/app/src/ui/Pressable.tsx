import { forwardRef, type ComponentRef, type ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { springs } from './theme';

const APressable = Animated.createAnimatedComponent(Pressable);

export interface PressProps extends Omit<PressableProps, 'style' | 'children'> {
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  /** how far it squashes on press */
  scaleTo?: number;
  /** fade while disabled (on by default) */
  dim?: boolean;
}

/** Squash on press, bounce back on release. Transform only, so it stays on the UI thread. */
export const PressableScale = forwardRef<ComponentRef<typeof View>, PressProps>(function PressableScale(
  { style, children, scaleTo = 0.96, onPressIn, onPressOut, disabled, dim = true, ...rest },
  ref,
) {
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <APressable
      ref={ref}
      {...rest}
      disabled={disabled}
      accessibilityRole={rest.accessibilityRole ?? 'button'}
      onPressIn={(e) => {
        scale.set(withSpring(scaleTo, springs.press));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.set(withSpring(1, springs.bounce));
        onPressOut?.(e);
      }}
      style={[style, animated, disabled && dim ? { opacity: 0.45 } : null]}
    >
      {children}
    </APressable>
  );
});
