import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createJourney } from '../src/journey/index.js';

test('journey orders equal-time events by sequence and records each signal once', () => {
  const casino = new EventEmitter();
  let players = {};
  const detector = { snapshot: () => ({ players }) };
  const journey = createJourney(casino, detector);
  const playerId = 'p_marco_92';
  const player = { playerId, name: 'marco_92', seat: 5 };
  const reason = { id: 'timing', label: 'Reacts like a metronome', detail: 'Unusually regular decisions' };
  const emit = (seq, t, type, data) => casino.emit('event', { seq, t, type, tableId: 't1', data });
  const report = (strength, hands, score, level) => ({
    ...player, score, hands, level, reasons: [{ ...reason, strength }],
  });
  const evidence = {
    stripe: { paymentIntentId: 'pi_test', dashboardUrl: 'https://dashboard.stripe.com/test/payments/pi_test' },
    obp: { backend: 'sandbox', bankId: 'houseedge01', counterpartyBankId: 'lumenneo01', transactionId: 'obp_tx' },
  };

  emit(1, 0, 'player_join', player);
  assert.equal(journey.get().player.playerId, playerId);
  emit(2, 1, 'suspicion', report(0.5, 0, 0, 'calm'));
  // A nested detector event can reach the journey listener before its triggering payment.
  emit(4, 2, 'suspicion', report(0.6, 0, 20, 'calm'));
  emit(3, 2, 'payment', { playerId, kind: 'deposit', method: 'card', amountEur: 2500, status: 'succeeded', ...evidence });
  emit(5, 3, 'suspicion', report(0.4, 9, 20, 'calm'));
  emit(6, 4, 'suspicion', report(0.8, 15, 41, 'watch'));
  emit(7, 4, 'alert', { ...player, to: 'watch', score: 41, hands: 15 });
  emit(8, 5, 'payment', { playerId, kind: 'cashout', method: 'bank', amountEur: 100, status: 'succeeded', ...evidence });
  emit(9, 6, 'payment', { playerId, kind: 'cashout', method: 'bank', amountEur: 2000, status: 'held', ...evidence });
  emit(10, 7, 'hold', { ...player, amountEur: 2000, risk: 90, reason: 'Timing', payment: evidence });
  players = { [playerId]: report(0.8, 80, 90, 'hold') };
  const result = journey.get();
  assert.deepEqual(result.steps.map(({ kind, hand }) => [kind, hand]),
    [['deposit', 0], ['signal', 0], ['level', 15], ['cashout', 15], ['hold', 15]]);
  assert.equal(result.steps[1].strength, 0.6);
  assert.deepEqual(result.steps[0].obp.transactionIds, ['obp_tx']);
  assert.deepEqual(result.steps[4].stripe, evidence.stripe);
  assert.equal(result.hands, 80);
  assert.equal(result.score, 90);

  emit(11, 8, 'player_join', { playerId: 'other', name: 'Other', seat: 0 });
  players.other = { score: 91, level: 'hold', hands: 90 };
  assert.equal(journey.get().player.playerId, 'other');
  emit(12, 0, 'reset', {});
  assert.deepEqual(journey.get(playerId), { player: null, score: 0, level: 'calm', hands: 0, steps: [] });
});

test('journey captures a signal from a settlement that did not publish suspicion', () => {
  const casino = new EventEmitter();
  const player = { playerId: 'player', name: 'Player', seat: 0, tableId: 't1', joinedT: 0 };
  const report = { ...player, score: 10, level: 'calm', hands: 8,
    reasons: [{ id: 'timing', label: 'Timing', detail: 'Regular decisions', strength: 0.51 }] };
  const journey = createJourney(casino, { snapshot: () => ({ players: { player: report } }) });
  casino.emit('event', { type: 'snapshot', seq: 1, t: 0, data: { players: [player] } });
  casino.emit('event', { type: 'settle', tableId: 't1', seq: 2, t: 200, data: { results: [] } });
  assert.deepEqual(journey.get('player').steps, [
    { t: 200, hand: 8, kind: 'signal', id: 'timing', title: 'Timing', detail: 'Regular decisions', strength: 0.51 },
  ]);
});
