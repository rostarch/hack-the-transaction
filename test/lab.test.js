import './hermetic.js';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createLab, toDetectorConfig } from '../src/lab/index.js';
import { createServer } from '../src/server.js';

test('seeded defender improves detection while keeping human false positives below 2%', () => {
  const lab = createLab({ seed: 7 });
  const first = lab.step();
  for (let index = 1; index < 50; index++) lab.step();

  const { best, round } = lab.state();
  assert.equal(round, 50);
  assert.ok(best.caughtPct > first.caughtPct);
  assert.ok(best.falsePosPct < 2);
  assert.ok(best.exposureEur < first.exposureEur);
  assert.ok(lab.history().some(({ attackers }) => attackers.some(({ adapted }) => adapted)));

  const firstFive = lab.history().slice(1, 6);
  assert.deepEqual(lab.reset(7), { ok: true, seed: 7 });
  assert.equal(lab.state().round, 0);
  assert.deepEqual(Array.from({ length: 5 }, () => lab.step()), firstFive);
});

test('auto-tune applies only accepted mutations and history retains the latest 500 rounds', () => {
  const applied = [];
  const events = [];
  const lab = createLab({ publish: (...event) => events.push(event) });
  assert.deepEqual(lab.setAutoTune(true, (config) => applied.push(toDetectorConfig(config))),
    { ok: true, autoTune: true });
  for (let index = 0; index < 50; index++) lab.step();

  const accepted = lab.history().slice(1).filter(({ change }) => !change.startsWith('No improvement'));
  assert.ok(accepted.length > 0);
  assert.deepEqual(applied, accepted.map(toDetectorConfig));
  assert.deepEqual(events.at(-1), ['lab_round', null, lab.state().last]);

  lab.setAutoTune(false);
  for (let index = 50; index < 505; index++) lab.step();
  assert.equal(applied.length, accepted.length);
  const recent = lab.history(600);
  assert.equal(recent.length, 500);
  assert.equal(recent[0].round, 6);
  assert.equal(recent.at(-1).round, 505);
  assert.equal(lab.history().length, 200);
  assert.deepEqual(lab.history(0), []);
});

test('lab HTTP routes return state and publish the round-zero reset on the casino stream', async (t) => {
  const server = createServer();
  t.after(() => server.close());
  const handle = server.listeners('request')[0];
  const stream = new EventEmitter();
  const frames = [];
  Object.assign(stream, {
    writeHead(status) { assert.equal(status, 200); },
    write(chunk) { frames.push(JSON.parse(chunk.slice('data: '.length))); },
    end() {},
    writableLength: 0,
  });
  await handle(Object.assign(Readable.from([]), { method: 'GET', url: '/api/stream' }), stream);

  async function request(method, url, payload, expectedStatus = 200) {
    const incoming = Object.assign(Readable.from(payload ? [JSON.stringify(payload)] : []), { method, url });
    let result;
    await handle(incoming, {
      writeHead(status) { assert.equal(status, expectedStatus); },
      end(contents) { result = JSON.parse(contents); },
    });
    return result;
  }

  const initial = await request('GET', '/api/lab/state');
  assert.equal(initial.running, false);
  assert.equal(initial.round, 0);
  assert.equal(initial.autoTune, false);
  assert.deepEqual(await request('POST', '/api/lab/autotune', { on: true }), { ok: true, autoTune: true });
  assert.deepEqual(await request('POST', '/api/lab/reset', { seed: 123 }), { ok: true, seed: 123 });
  const current = await request('GET', '/api/lab/state');
  assert.equal(current.seed, 123);
  assert.equal(current.round, 0);
  assert.equal(current.autoTune, true);
  assert.deepEqual(await request('GET', '/api/lab/history?limit=1'), { rounds: [current.last] });
  const reset = frames.at(-1);
  assert.equal(reset.type, 'lab_round');
  assert.equal(reset.tableId, null);
  assert.deepEqual(reset.data, current.last);
  await request('GET', '/api/lab/history?limit=-1', undefined, 400);
  await request('POST', '/api/lab/reset', { seed: '123' }, 400);
  await request('POST', '/api/lab/autotune', { on: 1 }, 400);
});
