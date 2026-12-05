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
  assert.match(baseline.grade, /^[DE]$/);
  const strict = await scale.run({ hands: 31, rules: { anomalyThreshold: 0 } });
  assert.equal(strict.grade, 'A');
  assert.equal(strict.exposureEurMonth, 0);
  assert.equal(strict.fraudBlockedPct, 100);
  assert.equal(strict.frictionPct, 100);
  assert.equal(baseline.curve.length, 10);
  assert.ok(baseline.curve[0].frictionPct > baseline.curve.at(-1).frictionPct);
  assert.ok(baseline.curve[0].exposureEurMonth < baseline.curve.at(-1).exposureEurMonth);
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
  assert.deepEqual(await scale.apply(fix.id), { before, after, roiPct, monthlyCostEur });
});

test('scale fixes cut default monthly exposure with low honest-player friction', async () => {
  const scale = createScale();
  const baseline = await scale.run({ seed: 7 });
  const result = await scale.apply('all');
  assert.deepEqual(result.before, baseline);
  assert.deepEqual(await scale.apply('all'), result);
  assert.match(baseline.grade, /^[DE]$/);
  assert.ok(baseline.exposureEurMonth >= 40_000 && baseline.exposureEurMonth <= 120_000);
  assert.ok(baseline.frictionPct < 3);
  assert.match(result.after.grade, /^[AB]$/);
  assert.ok(result.after.exposureEurMonth > 0 && result.after.exposureEurMonth < 10_000);
  assert.ok(result.after.frictionPct < 3);

  for (const [id, type] of [
    ['behavioural-bot', 'bot'], ['card-testing', 'card_tester'],
    ['graph', 'chip_dumper'], ['graph', 'launderer'],
  ]) {
    assert.ok(baseline.suggestions.find((fix) => fix.id === id)?.savesEurMonth > 0);
    const { before, after } = await scale.apply(id);
    assert.deepEqual(before, baseline);
    const group = after.byAttacker.find((item) => item.type === type);
    assert.ok(group.caught > group.attempts / 2);
    if (type === 'bot') assert.ok(group.caught < group.attempts);
  }
  assert.deepEqual(await scale.apply('all'), result);
});

test('apply compares custom run rules and fixes to the same seed and hands under defaults', async () => {
  const scale = createScale();
  const input = { seed: 12, hands: 47 };
  const baseline = await scale.run(input);
  const custom = await scale.run({ ...input, rules: { graphCheck: true } });
  assert.ok(custom.exposureEurMonth < baseline.exposureEurMonth);
  const result = await scale.apply('all');
  assert.deepEqual(result.before, baseline);
  assert.equal(result.after.rules.graphCheck, true);
  assert.deepEqual(await scale.apply('all'), result);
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
  const run = await send('/api/scale/run', 'POST', { seed: 7 });
  assert.equal(run.code, 200);
  const applied = await send('/api/scale/apply', 'POST', { suggestionId: 'all' });
  assert.equal(applied.code, 200);
  assert.deepEqual(JSON.parse(applied.result).before, JSON.parse(run.result));
  assert.deepEqual(await send('/api/scale/apply', 'POST', { suggestionId: 'all' }), applied);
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
  const posted = JSON.parse((await send('/api/presenter', 'POST', presenter)).result);
  assert.equal(posted.act, 'journey'); assert.equal(posted.playerId, playerId);
  assert.equal(JSON.parse((await send('/api/presenter')).result).act, 'journey');
  assert.ok(events.some(({ type, tableId, data }) => type === 'presenter' && tableId === null && data.act === 'journey'));
});
