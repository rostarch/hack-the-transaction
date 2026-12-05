import assert from 'node:assert/strict';
import test from 'node:test';
import {
  betAmount, decideAction, decksRemaining, hiLoValue, sampleThinkMs, trueCount,
} from '../bots/marco-core.js';

test('Hi-Lo counts low cards up, high cards down, and ignores a hidden or malformed card', () => {
  for (const rank of ['2', '3', '4', '5', '6']) assert.equal(hiLoValue({ rank }), 1);
  for (const rank of ['7', '8', '9']) assert.equal(hiLoValue({ rank }), 0);
  for (const rank of ['10', 'J', 'Q', 'K', 'A']) assert.equal(hiLoValue({ rank }), -1);
  assert.equal(hiLoValue(null), 0);
  assert.equal(hiLoValue({ rank: '1' }), 0);
});

test('true count uses fractional decks and a half-deck minimum', () => {
  assert.equal(decksRemaining(312), 6);
  assert.equal(decksRemaining(78), 1.5);
  assert.equal(trueCount(4, 104), 2);
  assert.equal(trueCount(-1, 104), -0.5);
  assert.equal(trueCount(3, 0), 6);
  assert.equal(trueCount(3, 13), 6);
});

test('the bet ramp floors the true count and caps the bet at twelve units', () => {
  for (const [count, bet] of [
    [-5, 25], [0, 25], [1.99, 25], [2, 50], [2.99, 50], [3, 100],
    [4, 150], [5, 200], [5.99, 200], [6, 300], [20, 300],
  ]) assert.equal(betAmount(count), bet);
});

function turn(total, rank, options) {
  return {
    total, dealerUp: { rank }, soft: false, pair: false, canDouble: true,
    canSplit: false, ...options,
  };
}

test('basic strategy covers hard totals, soft totals, and pairs', () => {
  assert.equal(decideAction(turn(16, '10'), -1).action, 'hit');
  assert.equal(decideAction(turn(11, '6'), 0).action, 'double');
  assert.equal(decideAction(turn(18, '9', { soft: true }), 0).action, 'hit');
  assert.equal(decideAction(turn(16, 'A', { pair: true, canSplit: true }), 0).action, 'split');
  assert.equal(decideAction(turn(18, '3', { soft: true, canDouble: false }), 0).action, 'stand');
});

test('index plays apply at their thresholds and preserve legal pair decisions', () => {
  assert.deepEqual(decideAction(turn(16, 'K'), 0), { action: 'stand', indexPlay: '16v10 stand' });
  assert.deepEqual(decideAction(turn(12, '3'), 2), { action: 'stand', indexPlay: '12v3 stand' });
  assert.equal(decideAction(turn(12, '3'), 1.99).action, 'hit');
  assert.equal(decideAction(turn(13, '2'), -1).action, 'hit');
  assert.equal(decideAction(turn(12, '5'), -2).action, 'stand');
  assert.equal(decideAction(turn(16, '10', { pair: true, canSplit: true }), 6).action, 'split');
  assert.equal(decideAction(turn(20, '5', { pair: true, canSplit: true }), 5).action, 'split');
  assert.equal(decideAction(turn(20, '5', { pair: true }), 5).action, 'stand');
  assert.equal(decideAction(turn(11, 'A', { canDouble: false }), 1).action, 'hit');
});

test('normal think times are clamped to 1100–1800 game milliseconds', () => {
  assert.equal(sampleThinkMs(() => 0), 1400);
  const samples = [1 - Number.EPSILON, 0, 1 - Number.EPSILON, 0.5];
  const random = () => samples.shift();
  assert.equal(sampleThinkMs(random), 1800);
  assert.equal(sampleThinkMs(random), 1100);
});
