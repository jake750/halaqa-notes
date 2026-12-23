import { useSettingsValue } from '../data/settings';
import { langOf, STRINGS, type Lang, type Strings } from './strings';

export { STRINGS, type Lang, type Strings };

export function useLang(): Lang {
  return langOf(useSettingsValue<string>('lang', ''));
}

export function useT(): Strings {
  return STRINGS[useLang()];
}
