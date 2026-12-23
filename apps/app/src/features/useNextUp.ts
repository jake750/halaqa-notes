import { useMemo } from 'react';
import { useDecks, useNow, useReviewData } from '../data/hooks';
import { STRINGS, useLang } from '../lib/i18n';
import { nextUp, nextUpText } from './nextUp';

/** One sentence for an empty queue: when the next card comes, or why no new ones do. */
export function useNextUp(): string {
  const decks = useDecks();
  const data = useReviewData();
  const now = useNow();
  const lang = useLang();
  return useMemo(() => nextUpText(nextUp(decks, data, now), STRINGS[lang], lang), [decks, data, now, lang]);
}
