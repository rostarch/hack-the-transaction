import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { createPresenter } from '../src/presenter/index.js';
import { createServer } from '../src/server.js';

test('presenter walks the ordered steps and stops at both ends', () => {
  const events = [];
  const casino = { publish: (...event) => events.push(event) };
  const journey = { get: () => ({ player: null, steps: [] }) };
  const presenter = createPresenter(casino, journey);
  const order = ['floor_calm', 'marco_flagged', 'table', 'journey_deposit', 'journey_signals',
    'journey_hold', 'stripe_hold', 'obp_trail', 'scale', 'scale_fixed'];

  assert.deepEqual(presenter.prev(), {
    index: 0, step: 'floor_calm', act: 'floor', sub: 0, playerId: 'p_marco_92', total: 10,
  });
  for (const [index, step] of order.entries()) {
    if (index === 0) continue;
    const state = presenter.next();
    assert.equal(state.index, index);
    assert.equal(state.step, step);
    assert.deepEqual(events.at(-1), ['presenter', null, state]);
  }
  assert.equal(presenter.next().step, 'scale_fixed');
  assert.equal(events.length, 9);
  for (const step of order.slice(0, -1).reverse()) assert.equal(presenter.prev().step, step);
  assert.equal(presenter.prev().index, 0);
  assert.equal(events.length, 18);
});

test('journey navigation counts just the selected player’s signals in both directions', () => {
  const casino = { publish() {} };
  const reports = {
    suspect: ['deposit', 'signal', 'level', 'signal', 'hold', 'signal'],
    guest: ['deposit', 'signal'],
  };
  const journey = {
    get(playerId = 'suspect') {
      return { player: { playerId }, steps: reports[playerId].map((kind) => ({ kind })) };
    },
  };
  const presenter = createPresenter(casino, journey);
  assert.equal(presenter.state().playerId, 'suspect');
  assert.equal(presenter.jump({ step: 'journey_deposit' }).index, 3);
  assert.equal(presenter.next().sub, 0);
  assert.equal(presenter.next().sub, 1);
  assert.equal(presenter.next().sub, 2);
  assert.equal(presenter.next().step, 'journey_hold');
  assert.equal(presenter.prev().sub, 2);
  assert.equal(presenter.prev().sub, 1);
  assert.equal(presenter.prev().sub, 0);
  assert.equal(presenter.prev().step, 'journey_deposit');

  assert.equal(presenter.jump({ step: 'journey_signals', playerId: 'guest' }).sub, 0);
  assert.equal(presenter.next().step, 'journey_hold');
  assert.equal(presenter.state().playerId, 'guest');
});

test('presenter HTTP routes support jumps and stream navigation and reset states', async (t) => {
  const server = createServer({ speed: 1 });
  t.after(() => server.close());
  const handle = server.listeners('request')[0];
  const frames = [];
  const stream = Object.assign(new EventEmitter(), {
    writeHead(status, headers) {
      assert.equal(status, 200);
      assert.match(headers['Content-Type'], /^text\/event-stream/);
    },
    write(frame) { frames.push(JSON.parse(frame.slice('data: '.length))); },
    end() {},
  });
  await handle({ method: 'GET', url: '/api/stream' }, stream);

  async function request(url, method, input, expectedStatus = 200) {
    const incoming = Object.assign(Readable.from(input ? [JSON.stringify(input)] : []), { method, url });
    let payload;
    await handle(incoming, {
      writeHead(status) { assert.equal(status, expectedStatus); },
      end(contents) { payload = JSON.parse(contents); },
    });
    return payload;
  }

  const get = () => request('/api/presenter', 'GET');
  const post = (input, status) => request('/api/presenter', 'POST', input, status);
  const presenterEvents = () => frames.filter(({ type }) => type === 'presenter');
  const initial = await get();
  assert.equal(initial.index, 0);
  assert.deepEqual(await request('/api/presenter/prev', 'POST'), initial);

  const legacy = await post({ act: 'journey', playerId: 'guest' });
  assert.equal(legacy.act, 'journey');
  assert.equal(legacy.playerId, 'guest');
  assert.equal(legacy.step, 'journey_deposit');
  assert.deepEqual(await get(), legacy);
  const next = await request('/api/presenter/next', 'POST');
  assert.equal(next.step, 'journey_signals');
  assert.equal(next.playerId, 'guest');
  assert.deepEqual(presenterEvents().map(({ tableId, data }) => [tableId, data]), [[null, legacy], [null, next]]);

  const indexed = await post({ index: 9, playerId: 'guest' });
  assert.equal(indexed.step, 'scale_fixed');
  for (const input of [{ index: -1 }, { index: 10 }, { index: 1.5 }, { step: 'missing' },
    { act: 'missing' }, { act: 'table', playerId: ' ' }, {}]) {
    assert.equal((await post(input, 400)).error, 'bad_request');
  }
  assert.deepEqual(await get(), indexed);

  assert.equal((await request('/api/reset', 'POST', { seed: 7 })).ok, true);
  const reset = await get();
  assert.notEqual(reset.playerId, 'guest');
  assert.deepEqual(reset, { ...initial, playerId: reset.playerId });
  const resetEvent = presenterEvents().at(-1);
  assert.equal(resetEvent.tableId, null);
  assert.notEqual(resetEvent.data.playerId, 'guest');
  assert.deepEqual(resetEvent.data, { ...initial, playerId: resetEvent.data.playerId });
});
