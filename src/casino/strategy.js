import { cardValue, handValue, isPair } from './hand.js';

export function basicAction(hand, dealerUp, { canDouble = false, canSplit = false } = {}) {
  const cards = Array.isArray(hand) ? hand : hand.cards;
  const up = cardValue(dealerUp);
  const { total, soft } = handValue(cards);

  if (canSplit && isPair(cards)) {
    const pair = cardValue(cards[0]);
    if (pair === 11 || pair === 8 ||
      (pair === 9 && ((up >= 2 && up <= 6) || up === 8 || up === 9)) ||
      (pair === 7 && up <= 7) ||
      (pair === 6 && up <= 6) ||
      (pair === 4 && (up === 5 || up === 6)) ||
      ((pair === 2 || pair === 3) && up <= 7)) return 'split';
  }

  if (soft) {
    if (total >= 19) return 'stand';
    if (total === 18) {
      if (canDouble && up >= 3 && up <= 6) return 'double';
      return up <= 8 ? 'stand' : 'hit';
    }
    const doubleFrom = total >= 17 ? 3 : total >= 15 ? 4 : 5;
    return canDouble && up >= doubleFrom && up <= 6 ? 'double' : 'hit';
  }

  if (total >= 17 || (total >= 13 && up <= 6) ||
    (total === 12 && up >= 4 && up <= 6)) return 'stand';
  if (canDouble && ((total === 11 && up <= 10) ||
    (total === 10 && up <= 9) || (total === 9 && up >= 3 && up <= 6))) return 'double';
  return 'hit';
}
