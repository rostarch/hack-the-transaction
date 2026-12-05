import test from 'node:test';
import assert from 'node:assert/strict';
import { Casino } from '../src/casino/index.js';
import { GameClock } from '../src/casino/clock.js';
import { Shoe } from '../src/casino/shoe.js';
import { Table } from '../src/casino/table.js';
import { createRng } from '../src/casino/rng.js';
import { dealerHits, handValue, isBlackjack, isPair } from '../src/casino/hand.js';
import { basicAction } from '../src/casino/strategy.js';

const card = (rank) => ({ rank, suit: 's' });
const cards = (...ranks) => ranks.map(card);

test('six decks cut at 234 cards, counting the burn', () => {
  const shoe = new Shoe(createRng(7), 'test');
  const counts = new Map();
  for (let i = 0; i < 312; i++) {
    assert.equal(shoe.cutReached, i >= 234);
    const { rank, suit } = shoe.draw();
    const key = rank + suit;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  assert.equal(counts.size, 52);
  assert.ok([...counts.values()].every((count) => count === 6));
  assert.equal(shoe.remaining, 0);
});

test('ace adjustment, soft totals, pairs, and natural blackjack', () => {
  assert.deepEqual(handValue(cards('A', 'A', '5')), { total: 17, soft: true });
  assert.deepEqual(handValue(cards('A', 'A', '5', 'K')), { total: 17, soft: false });
  assert.deepEqual(handValue(cards('A', '5', 'K', '9')), { total: 25, soft: false });
  assert.ok(isPair(cards('J', 'K')));
  assert.ok(isBlackjack(cards('A', 'J')));
  assert.equal(isBlackjack(cards('A', 'J'), true), false);
  assert.equal(isBlackjack(cards('7', '7', '7')), false);
});

test('dealer stands on soft 17 and player strategy follows S17 with DAS', () => {
  assert.equal(dealerHits(cards('A', '6')), false);
  assert.equal(dealerHits(cards('A', '5')), true);
  assert.equal(basicAction(cards('A', '7'), card('3'), { canDouble: true }), 'double');
  assert.equal(basicAction(cards('A', '7'), card('3')), 'stand');
  assert.equal(basicAction(cards('A', '7'), card('2'), { canDouble: true }), 'stand');
  assert.equal(basicAction(cards('4', '4'), card('5'), { canSplit: true }), 'split');
  assert.equal(basicAction(cards('8', '8'), card('A'), { canSplit: true }), 'split');
  assert.equal(basicAction(cards('6', '5'), card('A'), { canDouble: true }), 'hit');
});

test('same seed reproduces the first 50 cards independently at each table', () => {
  const casino = new Casino({ seed: 7, speed: 50 });
  try {
    const first = () => casino.tables.map(({ shoe }) =>
      Array.from({ length: 50 }, () => shoe.draw()));
    const sample = first();
    assert.equal(casino.truth().players.length, 38);
    assert.equal(casino.snapshot().tables[0].seats.filter((seat) => seat === null).length, 2);
    casino.reset({ seed: 7 });
    assert.deepEqual(first(), sample);
    assert.notDeepEqual(sample[0], sample[1]);
    casino.reset({ seed: 8 });
    assert.notDeepEqual(first(), sample);
  } finally {
    casino.close();
  }
});

test('changing clock speed updates existing waits and closing cancels them', async () => {
  const clock = new GameClock(1);
  const started = clock.now();
  const waiting = clock.sleep(1000);
  clock.setSpeed(50);
  // Keep the process live independently of the unref'ed game timer.
  const limit = AbortSignal.timeout(700);
  let guard;
  try {
    await new Promise((resolve, reject) => {
      guard = setTimeout(() => reject(new Error('Wait kept its original speed')), 700);
      waiting.then(resolve);
    });
    assert.ok(clock.now() - started >= 1000);
    assert.equal(limit.aborted, false);
    const cancelled = clock.sleep(50000);
    clock.close();
    assert.equal(await cancelled, false);
  } finally {
    clearTimeout(guard);
    clock.close();
  }
});

function scriptedRound(ranks, decisions) {
  const events = [];
  const clock = {
    closed: false,
    t: 0,
    now() { return this.t; },
    async sleep(ms, signal) {
      if (this.closed || signal?.aborted) return false;
      this.t += ms;
      return true;
    },
  };
  const player = { playerId: 'player', seat: 0, balance: 10000, hands: [], handsPlayed: 0 };
  const table = new Table({
    id: 't1', name: 'Test', clock, rng: createRng(7), record() {},
    emit(type, tableId, data) {
      events.push({ type, tableId, data });
      if (type === 'round_start') table.bet(player, 11);
      if (type === 'turn') table.action(player, decisions.shift());
      if (type === 'settle') clock.closed = true;
    },
  });
  table.seats[0] = player;
  table.shoe.cards.splice(1, ranks.length, ...cards(...ranks));
  return { table, player, events };
}

test('blackjack pays 3:2 while an S17 dealer stands', async () => {
  const { table, player, events } = scriptedRound(['A', 'A', 'K', '6'], []);
  await table.run();
  assert.equal(player.balance, 11650);
  assert.equal(events.find(({ type }) => type === 'dealer_done').data.total, 17);
  assert.deepEqual(events.find(({ type }) => type === 'settle').data.results, [{
    playerId: 'player', seat: 0, handIndex: 0, bet: 11, outcome: 'blackjack', net: 16.5, balance: 116.5,
  }]);
  const hole = events.find(({ type, data }) => type === 'card' && data.faceUp === false);
  assert.equal(hole.data.card, null);
  assert.equal(hole.data.total, 11);
});

test('split and double debit additional stakes and settle each hand', async () => {
  const { table, player, events } = scriptedRound(
    ['8', '6', '8', '10', '3', '9', 'K', '4'], ['split', 'double', 'stand'],
  );
  await table.run();
  assert.equal(player.balance, 11100);
  assert.equal(player.handsPlayed, 2);
  assert.deepEqual(events.find(({ type }) => type === 'settle').data.results.map(({ bet, net }) => [bet, net]),
    [[22, 22], [11, -11]]);
});

test('dealer blackjack peeks before a player decision', async () => {
  const { table, events } = scriptedRound(['8', 'A', '8', 'J'], []);
  await table.run();
  assert.equal(events.some(({ type }) => type === 'turn'), false);
  assert.equal(events.find(({ type }) => type === 'dealer_done').data.blackjack, true);
});

test('crossing the cut card completes settlement before shuffling and burns one card', async () => {
  const { table, events } = scriptedRound([], ['stand']);
  table.shoe.dealt = 233;
  table.shoe.cards.splice(233, 4, ...cards('K', '9', 'J', '8'));
  await table.run();
  const types = events.map(({ type }) => type);
  assert.equal(types.filter((type) => type === 'card').length, 4);
  assert.ok(types.indexOf('settle') < types.lastIndexOf('shuffle'));
  assert.equal(table.shoe.snapshot().remaining, 311);
  assert.equal(table.shoe.snapshot().shoeId, 't1-s2');
});
