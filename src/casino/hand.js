export function cardValue({ rank }) {
  if (rank === 'A') return 11;
  return Number(rank) || 10;
}

export function handValue(cards) {
  let total = 0;
  let softAces = 0;
  for (const card of cards) {
    if (!card) continue;
    total += cardValue(card);
    if (card.rank === 'A') softAces++;
  }
  while (total > 21 && softAces > 0) {
    total -= 10;
    softAces--;
  }
  return { total, soft: softAces > 0 };
}

export function isPair(cards) {
  return cards.length === 2 && cardValue(cards[0]) === cardValue(cards[1]);
}

export function isBlackjack(cards, fromSplit = false) {
  return !fromSplit && cards.length === 2 && handValue(cards).total === 21;
}

export function dealerHits(cards) {
  return handValue(cards).total < 17;
}

export function outcome(hand, dealerCards) {
  const { total } = handValue(hand.cards);
  const dealerTotal = handValue(dealerCards).total;
  const natural = isBlackjack(hand.cards, hand.fromSplit);
  const dealerNatural = isBlackjack(dealerCards);

  if (total > 21) return 'bust';
  if (dealerNatural) return natural ? 'push' : 'lose';
  if (natural) return 'blackjack';
  if (dealerTotal > 21 || total > dealerTotal) return 'win';
  return total === dealerTotal ? 'push' : 'lose';
}
