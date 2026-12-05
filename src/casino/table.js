import { Shoe } from './shoe.js';
import { cardValue, dealerHits, handValue, isBlackjack, isPair, outcome } from './hand.js';
import { CasinoError, euro } from './money.js';

const betWindowMs = 6000;
const turnTimeoutMs = 15000;
const dealMs = 450;
const actions = ['hit', 'stand', 'double', 'split'];
const newHand = (bet, cards = []) => ({ cards, bet, done: false, fromSplit: false });

export class Table {
  seats = Array(7).fill(null);
  phase = 'betting';
  round = 0;
  shoeNumber = 0;
  dealer = [];
  holeHidden = false;
  turn = null;
  minBet = 10;
  maxBet = 500;

  constructor({ id, name, clock, rng, emit, record, crowd }) {
    Object.assign(this, { id, name, clock, rng, emit, record, crowd });
    this.shuffle(false);
  }

  get roundId() { return this.id + '-r' + this.round; }
  event(type, data) { this.emit(type, this.id, data); }

  shuffle(announce = true) {
    this.shoe = new Shoe(this.rng, this.id + '-s' + ++this.shoeNumber);
    if (announce) this.announceShoe();
    this.shoe.draw(); // Burn face-down.
  }

  announceShoe() {
    const { shoeId, decks, cutAt } = this.shoe;
    this.event('shuffle', { shoeId, decks, cutAt });
  }

  snapshot() {
    const dealerCards = this.holeHidden ? [this.dealer[0], null] : [...this.dealer];
    const { id, name, phase, roundId, minBet, maxBet } = this;
    return {
      id, name, phase, roundId, minBet, maxBet, shoe: this.shoe.snapshot(),
      dealer: { cards: dealerCards, total: handValue(dealerCards).total },
      turn: this.turn && { seat: this.turn.seat, handIndex: this.turn.handIndex, deadlineT: this.turn.deadlineT },
      seats: this.seats.map((player, seat) => player && ({
        seat, playerId: player.playerId, name: player.name, avatar: player.avatar, balance: euro(player.balance),
        hands: player.hands.map(({ cards, bet, done }) => ({ cards: [...cards], bet: euro(bet), ...handValue(cards), done })),
      })),
    };
  }

  bet(player, amount) {
    if (this.phase !== 'betting' || this.clock.now() >= this.closesT) {
      throw new CasinoError('not_betting', 'Betting has closed', 409);
    }
    if (!Number.isInteger(amount) || amount < this.minBet || amount > this.maxBet) {
      throw new CasinoError('bad_amount', 'Bet must be a whole EUR amount from 10 to 500');
    }
    if (player.hands.length) throw new CasinoError('already_bet', 'You already bet in this round', 409);
    const cents = amount * 100;
    if (player.balance < cents) throw new CasinoError('insufficient', 'Insufficient balance', 402);
    player.balance -= cents;
    player.hands.push(newHand(cents));
    const { playerId, seat } = player;
    const balance = euro(player.balance);
    this.event('bet', { roundId: this.roundId, playerId, seat, amount, balance });
    return { ok: true, roundId: this.roundId, balance };
  }

  action(player, action) {
    const turn = this.turn;
    if (!turn || player !== turn.player || turn.action || this.clock.now() >= turn.deadlineT) {
      throw new CasinoError('not_your_turn', 'There is no open turn for this player', 409);
    }
    if (!actions.includes(action) || (action === 'double' && !turn.canDouble) ||
      (action === 'split' && !turn.canSplit)) {
      throw new CasinoError('illegal_action', 'That action is unavailable', 409);
    }
    const thinkMs = Math.floor(this.clock.now() - turn.startedT);
    this.choose(turn, action, thinkMs, false);
    return { ok: true, thinkMs };
  }

  choose(turn, action, thinkMs, timedOut) {
    turn.action = action;
    turn.cancel.abort();
    const { playerId, seat, handIndex, total, soft, dealerUp } = turn;
    this.event('decision', {
      roundId: this.roundId, playerId, seat, handIndex, action, thinkMs, total, soft, dealerUp, timedOut,
    });
  }

  async deal(player = null, handIndex = 0, faceUp = true) {
    if (!await this.clock.sleep(dealMs)) return false;
    const cards = player ? player.hands[handIndex].cards : this.dealer;
    const card = this.shoe.draw();
    cards.push(card);
    if (!faceUp) this.holeHidden = true;
    const visible = faceUp ? cards : cards.slice(0, -1);
    const { remaining, dealt } = this.shoe;
    this.event('card', {
      roundId: this.roundId, to: player?.playerId ?? 'dealer', seat: player?.seat ?? null,
      handIndex, card: faceUp ? card : null, faceUp, ...handValue(visible), shoe: { remaining, dealt },
    });
    return true;
  }

  async playHand(player, handIndex) {
    const hand = player.hands[handIndex];
    while (!hand.done && handValue(hand.cards).total < 21) {
      const pair = isPair(hand.cards);
      const canDouble = hand.cards.length === 2 && player.balance >= hand.bet;
      const canSplit = canDouble && pair && player.hands.length < 4;
      const { playerId, seat } = player;
      const startedT = this.clock.now();
      const deadlineT = Math.ceil(startedT + turnTimeoutMs);
      const dealerUp = this.dealer[0];
      const data = { roundId: this.roundId, playerId, seat, handIndex, ...handValue(hand.cards),
        pair, canDouble, canSplit, dealerUp, deadlineT };
      const turn = { ...data, player, startedT, cancel: new AbortController() };
      this.turn = turn;
      this.event('turn', data);
      this.crowd?.think(this, turn);
      await this.clock.sleep(deadlineT - this.clock.now(), turn.cancel.signal);
      if (this.clock.closed) return;
      if (!turn.action) this.choose(turn, 'stand', turnTimeoutMs, true);
      this.turn = null;

      if (turn.action === 'stand') break;
      if (turn.action === 'split') {
        player.balance -= hand.bet;
        const splitAces = hand.cards[0].rank === 'A';
        const second = newHand(hand.bet, [hand.cards.pop()]);
        player.hands.splice(handIndex + 1, 0, second);
        hand.fromSplit = second.fromSplit = true;
        if (!await this.deal(player, handIndex) || !await this.deal(player, handIndex + 1)) return;
        hand.done = second.done = splitAces;
        continue;
      }
      if (turn.action === 'double') {
        player.balance -= hand.bet;
        hand.bet *= 2;
      }
      if (!await this.deal(player, handIndex)) return;
      if (turn.action === 'double') break;
    }
    hand.done = true;
  }

  settle(players) {
    const results = [];
    for (const player of players) {
      const { playerId, seat } = player;
      let roundNet = 0;
      player.hands.forEach((hand, handIndex) => {
        hand.done = true;
        const result = outcome(hand, this.dealer);
        const net = { win: hand.bet, lose: -hand.bet, push: 0, blackjack: hand.bet * 3 / 2, bust: -hand.bet }[result];
        player.balance += hand.bet + net;
        player.handsPlayed++;
        roundNet += net;
        this.record(net);
        results.push({
          playerId, seat, handIndex, bet: euro(hand.bet), outcome: result, net: euro(net), balance: euro(player.balance),
        });
      });
      this.crowd?.settled(player, roundNet);
    }
    this.event('settle', { roundId: this.roundId, results });
  }

  async run() {
    this.announceShoe();
    while (!this.clock.closed) {
      this.phase = 'betting';
      this.round++;
      this.dealer = [];
      this.holeHidden = false;
      for (const player of this.seats) if (player) player.hands = [];
      this.closesT = Math.ceil(this.clock.now() + betWindowMs);
      this.event('round_start', {
        roundId: this.roundId, betWindowMs, closesT: this.closesT,
        seats: this.seats.flatMap((player, seat) => player ? [{ seat, playerId: player.playerId }] : []),
      });
      this.crowd?.bet(this);
      if (!await this.clock.sleep(this.closesT - this.clock.now())) return;
      const players = this.seats.filter((player) => player?.hands.length);
      if (!players.length) continue;

      this.phase = 'dealing';
      for (const player of players) if (!await this.deal(player)) return;
      if (!await this.deal()) return;
      for (const player of players) if (!await this.deal(player)) return;
      if (!await this.deal(null, 0, false)) return;

      this.phase = 'players';
      if (cardValue(this.dealer[0]) < 10 || !isBlackjack(this.dealer)) {
        for (const player of players) {
          for (let i = 0; i < player.hands.length && !this.clock.closed; i++) await this.playHand(player, i);
          if (this.clock.closed) return;
        }
      }

      this.phase = 'dealer';
      this.holeHidden = false;
      this.event('hole_reveal', { roundId: this.roundId, card: this.dealer[1] });
      if (players.some(({ hands }) => hands.some((hand) =>
        handValue(hand.cards).total <= 21 && !isBlackjack(hand.cards, hand.fromSplit)))) {
        while (dealerHits(this.dealer)) if (!await this.deal()) return;
      }
      const { total } = handValue(this.dealer);
      this.event('dealer_done', { roundId: this.roundId, total, bust: total > 21, blackjack: isBlackjack(this.dealer) });

      this.phase = 'settle';
      this.settle(players);
      this.phase = 'pause';
      if (this.shoe.cutReached) this.shuffle();
      this.crowd?.rotate(this);
      if (!await this.clock.sleep(2500)) return;
    }
  }
}
