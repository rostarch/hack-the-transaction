const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const suits = ['s', 'h', 'd', 'c'];

export class Shoe {
  decks = 6;
  cutAt = 234;
  dealt = 0;

  constructor(rng, shoeId) {
    this.shoeId = shoeId;
    this.cards = Array.from({ length: this.decks }, () =>
      suits.flatMap((suit) => ranks.map((rank) => ({ rank, suit })))).flat();
    for (let i = this.cards.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [this.cards[i], this.cards[j]] = [this.cards[j], this.cards[i]];
    }
  }

  get remaining() { return this.cards.length - this.dealt; }
  get cutReached() { return this.dealt >= this.cutAt; }

  draw() {
    if (!this.remaining) throw new Error('Shoe exhausted');
    return this.cards[this.dealt++];
  }

  snapshot() {
    const { decks, remaining, dealt, cutAt, shoeId } = this;
    return { decks, remaining, dealt, cutAt, shoeId };
  }
}
