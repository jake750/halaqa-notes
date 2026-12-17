import { getStore } from './store';
import { useYSelector } from './hooks';

/** UI preferences live in the personal Y.Doc (persisted like everything else). */
export function useSettingsValue<T extends string | number>(key: string, fallback: T): T {
  const value = useYSelector(getStore().personal, (d) => d.getMap('settings').get(key) as T | undefined, [key]);
  return value ?? fallback;
}

export function setSetting(key: string, value: string | number): void {
  getStore().personal.getMap('settings').set(key, value);
}
