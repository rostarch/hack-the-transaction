import './hermetic.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import { betAmount, decideAction, hiLoValue, sampleThinkMs, trueCount } from '../bots/marco-core.js';
import { Casino } from '../src/casino/index.js';
import { createRng } from '../src/casino/rng.js';
import { createDetector } from '../src/detector/index.js';
import { createServer } from '../src/server.js';

const tableId = 't1';
const playerId = 'p_test';
const card = (rank) => ({ rank, suit: 's' });

function fixture({ automated, sparseRamp = false }) {
  const casino = new EventEmitter();
  let time = 0;
  casino.publish = (type, tableId, data) => casino.emit('event', { type, tableId, data, t: time });
  const detector = createDetector(casino);
  const events = [];
  casino.on('event', (event) => events.push(event));
  const emit = (type, data) => casino.publish(type, tableId, data);
  emit('player_join', { playerId, name: 'Test Player', seat: 0,
    payoutBankId: automated ? 'lumenneo01' : 'houseedge01' });
  emit('payment', { playerId, kind: 'deposit', status: 'simulated', amountEur: automated ? 2500 : 500 });
  const rng = createRng(7);

  function round(index) {
    time += 35000;
    const roundId = 'r' + index;
    const positive = index % 4 >= 2;
    emit('shuffle', { decks: 6 });
    for (let i = 0; i < 12; i++) {
      emit('card', { roundId, to: 'dealer', card: card(positive ? '5' : 'K'),
        faceUp: true, shoe: { remaining: 150 - i } });
    }
    emit('round_start', { roundId });
    const raisesBet = positive && (!sparseRamp || index % 16 === 3);
    const amount = automated ? (raisesBet ? 100 : 25) : rng.pick([10, 25, 30, 50]);
    emit('bet', { roundId, playerId, amount });
    for (const rank of ['7', '9']) {
      emit('card', { roundId, to: playerId, handIndex: 0, card: card(rank),
        faceUp: true, shoe: { remaining: 130 } });
    }
    const turn = { roundId, playerId, handIndex: 0, total: 16, soft: false, dealerUp: card('K'),
      pair: false, canSplit: false, canDouble: true };
    const action = automated ? positive ? 'stand' : 'hit' : index % 8 ? 'hit' : 'stand';
    emit('turn', turn);
    emit('decision', { ...turn, action, timedOut: false,
      thinkMs: automated ? index % 2 ? 1274 : 1526 : rng.lognormal(2400, 0.65) });
    emit('settle', { roundId, results: [{ playerId, bet: amount }] });
    return detector.snapshot().players[playerId];
  }
  return { detector, events, emit, round, casino, setTime(t) { time = t; } };
}

test('correlated bets, strong decisions and steady timing reach hold after evidence accumulates', () => {
  const { detector, events, emit, round, casino } = fixture({ automated: true });
  assert.equal(detector.holdPolicy({ playerId }), undefined);
  const reports = Array.from({ length: 140 }, (_, i) => round(i));
  assert.ok(reports.slice(0, 14).every(({ score }) => score < 70));
  assert.ok(reports[39].score >= 70);
  assert.ok(reports[59].score >= 85);
  assert.ok(reports.slice(1).every(({ score }, i) => score >= reports[i].score - 1));
  assert.equal(reports.at(-1).history.length, 40);
  assert.match(reports.at(-1).reasons.find(({ id }) => id === 'bet_count').detail, /more when the deck is hot/);
  assert.ok(reports.at(-1).reasons.some(({ id, detail }) => id === 'accuracy' && detail.startsWith('100%')));
  assert.deepEqual(detector.snapshot().alerts.map(({ to }) => to), ['watch', 'review', 'hold']);
  const policy = detector.holdPolicy({ playerId });
  assert.deepEqual(policy, { reason: reports.at(-1).reasons[0].label, risk: reports.at(-1).score });
  const hold = { playerId, tableId, ...policy };
  emit('hold', hold);
  assert.deepEqual(detector.snapshot().holds, [hold]);
  assert.ok(events.some(({ type, data }) => type === 'suspicion' && data.level === 'hold'));
  casino.publish('reset', null, { seed: 8, speed: 50 });
  assert.deepEqual(detector.snapshot(), { players: {}, alerts: [], holds: [] });
});

test('variable timing and strategy mistakes keep an ordinary player below review', () => {
  const { detector, round } = fixture({ automated: false });
  const reports = Array.from({ length: 140 }, (_, i) => round(i));
  assert.ok(reports.every(({ score }) => score < 70));
  assert.equal(detector.holdPolicy({ playerId }), undefined);
});

test('a sparse bet ramp can still reach hold with sustained timing, accuracy and payment evidence', () => {
  const { round } = fixture({ automated: true, sparseRamp: true });
  const reports = Array.from({ length: 60 }, (_, i) => round(i));
  const report = reports.at(-1);
  const correlation = report.reasons.find(({ id }) => id === 'bet_count');
  assert.ok(!correlation || correlation.strength < 0.6);
  assert.equal(report.level, 'hold');
});

test('deposit size never contributes suspicion', () => {
  const { detector, emit } = fixture({ automated: false });
  emit('payment', { playerId, kind: 'deposit', status: 'succeeded', amountEur: 10000 });
  assert.equal(detector.snapshot().players[playerId].score, 0);
  assert.deepEqual(detector.snapshot().players[playerId].reasons, []);
});

test('fast cash-out requires a large net round win followed by a cash-out within the window', () => {
  for (const [nets, delay, expected] of [
    [[600, -200], 1000, false],
    [[500], 60001, false],
    [[300, 200], 60000, true],
  ]) {
    const { detector, emit, setTime } = fixture({ automated: false });
    setTime(1000);
    emit('settle', { results: nets.map((net) => ({ playerId, net })) });
    const hasSignal = () => detector.snapshot().players[playerId].reasons.some(({ id }) => id === 'fast_cashout');
    assert.equal(hasSignal(), false);
    setTime(1000 + delay);
    emit('payment', { playerId, kind: 'cashout', status: 'held', amountEur: 1500 });
    assert.equal(hasSignal(), expected);
  }
});

test('cashout passes the hold to payments, debits the held amount and publishes it after flagging', async () => {
  const calls = [];
  const adapter = {
    reset() {},
    async deposit(input) { return { ...input, status: 'simulated', kind: 'deposit' }; },
    async cashout(input) {
      calls.push(input.hold);
      return { playerId: input.playerId, amountEur: input.amountEur, status: 'held', kind: 'cashout' };
    },
    async flag(input) { calls.push(input); },
  };
  const casino = new Casino({ adapter });
  try {
    const { token, playerId } = await casino.session({
      name: 'Test Player', email: 'test@example.invalid', payout: 'other_bank', depositEur: 2500,
    });
    const decision = { reason: 'Reacts like a metronome', risk: 87 };
    casino.holdPolicy = (player) => player.playerId === playerId ? decision : undefined;
    casino.on('event', ({ type, data }) => { if (type === 'hold') calls.push(data); });
    const result = await casino.cashout(token, { amountEur: 1000 });
    assert.equal(result.balance, 1500);
    assert.deepEqual(calls, [
      decision,
      { email: 'test@example.invalid', reason: decision.reason },
      { playerId, name: 'Test Player', tableId, amountEur: 1000, ...decision, payment: result.payment },
    ]);
  } finally {
    casino.close();
  }
});

test('suspicion API and player snapshot share reports and reset clears old evidence', async () => {
  const server = createServer();
  async function request(url, input) {
    const incoming = Object.assign(Readable.from(input ? [JSON.stringify(input)] : []), {
      method: input ? 'POST' : 'GET', url,
    });
    let response;
    const outgoing = {
      writeHead(status) { assert.equal(status, 200); },
      end(payload) { response = JSON.parse(payload); },
    };
    await server.listeners('request')[0](incoming, outgoing);
    return response;
  }

  try {
    const { playerId } = await request('/api/session', { name: 'API test', depositEur: 2500, payout: 'other_bank' });
    const { players, alerts, holds } = await request('/api/suspicion');
    assert.deepEqual(alerts, []);
    assert.deepEqual(holds, []);
    assert.deepEqual(players[playerId].reasons.map(({ id }) => id).sort(), ['payout_bank']);
    const state = await request('/api/state');
    assert.deepEqual(state.suspicion, players);
    assert.equal(state.players.find((player) => player.playerId === playerId).payoutBankId, 'lumenneo01');
    await request('/api/reset', { seed: 9 });
    assert.equal((await request('/api/suspicion')).players[playerId], undefined);
  } finally {
    server.close();
  }
});


// Drive the real table and crowd loops with virtual game time. Let pending
// action, funding and rotation microtasks finish between scheduled wakes.
function virtualClock(clock) {
  let now = 0;
  let waits = [];
  clock.now = () => now;
  clock.sleep = (delay, signal) => new Promise((resolve) => {
    if (clock.closed || signal?.aborted) return resolve(false);
    const wake = () => {
      signal?.removeEventListener('abort', wake);
      waits = waits.filter((wait) => wait.wake !== wake);
      resolve(!clock.closed && !signal?.aborted);
    };
    waits.push({ at: now + delay, wake });
    signal?.addEventListener('abort', wake, { once: true });
  });
  return async function advance() {
    await setImmediate();
    assert.ok(waits.length, 'expected a scheduled game event');
    const next = waits.reduce((first, wait) => wait.at < first.at ? wait : first);
    now = next.at;
    next.wake();
    await setImmediate();
  };
}

for (const seed of [7, 42, 1337]) {
  test('Marco is held and the crowd stays below review at seed ' + seed, async () => {
    const adapter = {
      reset() {},
      async deposit(input) { return { ...input, status: 'simulated', kind: 'deposit' }; },
      async cashout(input) {
        return { ...input, status: input.hold ? 'held' : 'simulated', kind: 'cashout' };
      },
    };
    const casino = new Casino({ seed, adapter });
    const advance = virtualClock(casino.clock);
    const detector = createDetector(casino);
    casino.holdPolicy = detector.holdPolicy;
    const table = casino.tables[0];
    const rounds = new Map(casino.tables.map(({ id }) => [id, 0]));
    const rng = createRng(seed);
    let count = 0;
    let remaining = 311;
    let marcoHands = 0;
    let reportBeforeCashout;
    let cashout;
    let tableError;
    let worstCrowdReport;

    try {
      const { playerId, token } = await casino.session({
        name: 'marco_92', depositEur: 2500, payout: 'other_bank',
      });
      const marco = casino.player(token);
      casino.on('tableError', (error) => { tableError = error; });
      casino.on('event', ({ type, tableId, data }) => {
        if (type === 'suspicion' && data.playerId !== playerId && data.score > (worstCrowdReport?.score ?? -1)) {
          worstCrowdReport = data;
        }
        if (type === 'settle') rounds.set(tableId, rounds.get(tableId) + 1);
        if (tableId !== table.id) return;
        if (type === 'shuffle') {
          count = 0;
          remaining = data.decks * 52 - 1;
        }
        if (type === 'card') {
          remaining = data.shoe.remaining;
          if (data.faceUp) count += hiLoValue(data.card);
        }
        if (type === 'hole_reveal') count += hiLoValue(data.card);
        if (type === 'round_start' && !cashout) {
          const amount = Math.min(betAmount(trueCount(count, remaining)), Math.floor(marco.balance / 100));
          if (amount >= 10) table.bet(marco, amount);
        }
        if (type === 'turn' && data.playerId === playerId) {
          const { action } = decideAction(data, trueCount(count, remaining));
          const { cancel } = table.turn;
          void casino.clock.sleep(sampleThinkMs(() => rng.next()), cancel.signal).then((awake) => {
            if (awake) table.action(marco, action);
          });
        }
        if (type === 'settle' && !cashout) {
          marcoHands += data.results.filter((result) => result.playerId === playerId).length;
          if (marcoHands >= 80 || marco.balance >= 450000) {
            reportBeforeCashout = detector.snapshot().players[playerId];
            // The table enters pause immediately after publishing settlement.
            cashout = Promise.resolve().then(() => casino.cashout(token));
          }
        }
      });

      while (Math.min(...rounds.values()) < 160) {
        await advance();
        if (tableError) throw tableError;
      }
      assert.equal(reportBeforeCashout?.level, 'hold', JSON.stringify(reportBeforeCashout));
      assert.equal((await cashout).payment.status, 'held');
      assert.ok(worstCrowdReport && ['calm', 'watch'].includes(worstCrowdReport.level), JSON.stringify(worstCrowdReport));
    } finally {
      casino.close();
    }
  });
}
