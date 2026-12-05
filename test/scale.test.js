import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough, Readable } from 'node:stream';
import { createScale } from '../src/scale/index.js';
import { createServer } from '../src/server.js';

test('scale replays a seed, accounts for all attempts and grades monthly exposure', async () => {
  const scale = createScale();
  const baseline = await scale.run({ seed: 7, hands: 31 });
  assert.deepEqual(await scale.run({ seed: 7, hands: 31 }), baseline);
  assert.notDeepEqual(await scale.run({ seed: 8, hands: 31 }), baseline);
  assert.equal(baseline.byAttacker.length, 5);
  assert.ok(baseline.byAttacker.every(({ attempts }) => attempts > 0));
  assert.equal(baseline.byAttacker.reduce((sum, { attempts }) => sum + attempts, 0), 31);
  assert.equal(baseline.grade, 'F');
  const strict = await scale.run({ hands: 31, rules: { anomalyThreshold: 0 } });
  assert.equal(strict.grade, 'A');
  assert.equal(strict.exposureEurMonth, 0);
  assert.equal(strict.fraudBlockedPct, 100);
  assert.equal(strict.frictionPct, 100);
  assert.equal(baseline.curve.length, 10);
  for (let i = 1; i < baseline.curve.length; i++) {
    const previous = baseline.curve[i - 1];
    const current = baseline.curve[i];
    assert.ok(current.threshold > previous.threshold);
    assert.ok(current.fraudBlockedPct <= previous.fraudBlockedPct);
    assert.ok(current.frictionPct <= previous.frictionPct);
    assert.ok(current.exposureEurMonth >= previous.exposureEurMonth);
  }
});

test('applying a fix replays the baseline cohort and returns net ROI', async () => {
  const scale = createScale();
  assert.equal(await scale.apply('all'), null);
  const baseline = await scale.run({ hands: 31 });
  const fix = baseline.suggestions[0];
  assert.ok(fix.savesEurMonth > 0);
  assert.equal(await scale.apply('missing'), null);
  const { before, after, roiPct, monthlyCostEur } = await scale.apply(fix.id);
  assert.deepEqual(before, baseline);
  assert.equal(monthlyCostEur, 2000);
  assert.equal(Math.round((before.exposureEurMonth - after.exposureEurMonth) * 100), Math.round(fix.savesEurMonth * 100));
  assert.equal(roiPct, Math.round((fix.savesEurMonth / monthlyCostEur - 1) * 1000) / 10);
  assert.deepEqual(await scale.report(), after);
});

test('C4A HTTP routes and presenter SSE work through the server request listener', async (t) => {
  const server = createServer({ speed: 1 });
  t.after(() => server.close());
  const listener = server.listeners('request')[0];
  const request = (url, method = 'GET', body) => Object.assign(
    Readable.from(body === undefined ? [] : [JSON.stringify(body)]), { method, url, headers: {} });
  async function send(url, method, body) {
    let code, headers, result;
    await listener(request(url, method, body), {
      writeHead(status, values) { code = status; headers = values; },
      end(value) { result = value; },
    });
    return { code, headers, result };
  }

  assert.equal((await send('/join')).code, 200);
  assert.match((await send('/join')).result.toString(), /\/tokens\.css/);
  assert.equal((await send('/api/scale/run', 'POST', { hands: 0 })).code, 400);
  assert.equal((await send('/api/scale/apply', 'POST', { suggestionId: 'all' })).code, 400);
  assert.equal((await send('/api/scale/run', 'POST', { hands: 15 })).code, 200);
  assert.equal((await send('/api/scale/apply', 'POST', { suggestionId: 'all' })).code, 200);
  const report = await send('/api/scale/report');
  assert.equal(report.headers['Content-Disposition'], 'inline');
  assert.match(report.result, /Stripe mode off/);
  assert.match(report.result, /Open Bank Project backend local/);

  const joined = await send('/api/session', 'POST', { name: 'marco_92', depositEur: 100, tableId: 't1' });
  assert.equal(joined.code, 200);
  const { playerId } = JSON.parse(joined.result);
  const journey = JSON.parse((await send('/api/journey/' + playerId)).result);
  assert.equal(journey.steps[0].kind, 'deposit');
  assert.equal((await send('/api/journey/missing')).code, 404);
  assert.equal((await send('/api/journey')).code, 200);

  const stream = new PassThrough();
  stream.writeHead = () => {};
  const events = [];
  stream.on('data', (chunk) => {
    const frame = chunk.toString();
    if (frame.startsWith('data: ')) events.push(JSON.parse(frame.slice(6)));
  });
  await listener(request('/api/stream'), stream);
  assert.equal((await send('/api/presenter', 'POST', { act: 'invalid' })).code, 400);
  const presenter = { act: 'journey', playerId };
  assert.deepEqual(JSON.parse((await send('/api/presenter', 'POST', presenter)).result), presenter);
  assert.deepEqual(JSON.parse((await send('/api/presenter')).result), presenter);
  assert.deepEqual(events.filter(({ type }) => type === 'presenter').map(({ tableId, data }) => ({ tableId, data })),
    [{ tableId: null, data: presenter }]);
});
