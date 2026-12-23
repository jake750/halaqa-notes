import { cardKey, isNew, startOfDay } from '@halaqa/core';
import { waitingTime } from '../lib/format';
import type { Lang, Strings } from '../lib/strings';
import type { DeckInfo } from '../data/hooks';
import type { ReviewData } from '../data/personal-index';

/** What to expect once today's queue is empty. */
export type NextUp = { kind: 'later'; in: number } | { kind: 'tomorrow' } | { kind: 'off' } | { kind: 'none' };

export function nextUp(decks: readonly DeckInfo[], { reviews, settings }: Pick<ReviewData, 'reviews' | 'settings'>, now: number): NextUp {
  let next = Infinity;
  let unseen = false;
  for (const deck of decks) {
    for (const card of deck.cards) {
      const state = reviews[cardKey(deck.groupId, card.id)];
      if (!state || isNew(state)) unseen = true;
      else if (state.dueAt > now) next = Math.min(next, state.dueAt);
    }
  }
  // 36 hours after midnight is noon tomorrow, also on the day the clocks change.
  const tomorrow = startOfDay(startOfDay(now) + 36 * 3_600_000);
  if (next < tomorrow) return { kind: 'later', in: next - now };
  if (unseen) return { kind: settings.newPerDay > 0 ? 'tomorrow' : 'off' };
  return next < Infinity ? { kind: 'later', in: next - now } : { kind: 'none' };
}

export function nextUpText(next: NextUp, t: Strings, lang: Lang): string {
  switch (next.kind) {
    case 'later':
      return t.nextCardIn(waitingTime(next.in, lang));
    case 'tomorrow':
      return t.newTomorrow;
    case 'off':
      return t.newCardsOff;
    case 'none':
      return t.dueTodaySub(0);
  }
}
