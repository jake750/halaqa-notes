import { useCallback } from 'react';
import { Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';

/** Names the browser tab after the screen in front, so open tabs, history and screen readers can tell pages apart. */
export function usePageTitle(title?: string): void {
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === 'web') document.title = title ? `${title} · Halaqa` : 'Halaqa';
    }, [title]),
  );
}
