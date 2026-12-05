import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { PassThrough, Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import { createServer } from '../src/server.js';
import { DEFAULT_RULES } from '../src/engine/index.js';

test('HTTP routes serve state, rounds, rule changes, reset, admin and the public index', async (t) => {
  const accounts = new Map();
  const status = { backend: 'local', label: 'Test bank', entitlements: [] };
  let paymentsCalls = 0;
  let bankListCalls = 0;
  const server = createServer({
    bank: {
      obpStatus: () => status,
      initObp: async () => status,
      publicBanks: async () => { bankListCalls++; return ['sandbox.bank']; },
      createAccount: async (account) => { accounts.set(account.accountId, account); },
      getAffordability: async (id) => ({ ...accounts.get(id), backend: 'local' }),
    },
    mode: () => 'off',
    payments: async (items) => {
      paymentsCalls++;
      return items.map(({ label, kind, pm, amountEur }) => ({
        label, kind, pm, amountEur, status: 'skipped', id: null, detail: 'test',
      }));
    },
  });
  let base;
  try {
    await once(server.listen(0, '127.0.0.1'), 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  } catch (error) {
    if (error.code !== 'EPERM' && error.code !== 'EACCES') throw error;
    t.diagnostic('Sandbox prohibits binding a port. Exercising the HTTP request listener directly.');
  }
  async function request(path, { method = 'GET', body } = {}) {
    const raw = JSON.stringify(body);
    if (base) return fetch(base + path, { method, body: raw });
    const incoming = Object.assign(Readable.from(raw === undefined ? [] : [raw]), { method, url: path });
    let status;
    let headers;
    let response;
    const outgoing = {
      writeHead(code, values) { status = code; headers = values; },
      end(contents) { response = new Response(contents, { status, headers }); },
    };
    await server.listeners('request')[0](incoming, outgoing);
    return response;
  }
  async function get(path) { return (await request(path)).json(); }
  async function post(path, body, expectedStatus = 200) {
    const response = await request(path, { method: 'POST', body });
    assert.equal(response.status, expectedStatus);
    return response.json();
  }

  const initial = await get('/api/arena/state');
  assert.deepEqual(initial, {
    round: 0, generation: 0, rules: DEFAULT_RULES, defaultRules: DEFAULT_RULES,
    obp: { backend: 'local', label: status.label, publicBanks: [] }, stripe: { mode: 'off' }, last: null,
  });
  assert.deepEqual((await get('/api/arena/state')).obp.publicBanks, ['sandbox.bank']);
  assert.equal(bankListCalls, 1);
  assert.deepEqual(await get('/api/arena/admin/obp'), status);

  const first = await post('/api/arena/round', { stripe: false });
  assert.equal(first.round, 1);
  assert.equal(first.actors.length, 75);
  assert.deepEqual(first.payments, []);
  assert.equal(paymentsCalls, 0);
  assert.deepEqual((await get('/api/arena/state')).last, first);

  const suggestion = first.suggestions.find((entry) => entry.id === 'S1');
  const applied = await post('/api/arena/rules', { suggestionId: 'S1' });
  assert.equal(applied.rules[suggestion.ruleKey], suggestion.to);
  assert.deepEqual(await post('/api/arena/rules', { suggestionId: 'S1' }), applied);
  assert.match((await post('/api/arena/rules', { suggestionId: 'unknown' }, 400)).error, /suggestion/i);
  assert.ok((await post('/api/arena/rules', { patch: { graphCheck: 'yes' } }, 400)).error);
  assert.equal((await post('/api/arena/rules', { patch: { graphCheck: true } })).rules.graphCheck, true);
  const next = await post('/api/arena/round');
  assert.equal(next.generation, 0); // replay: same attackers vs new rules
  assert.deepEqual(next.adaptations, []);
  assert.equal(paymentsCalls, 1);
  assert.equal(next.payments.length, 7);
  assert.ok(next.payments.every((payment) => payment.status === 'skipped'));
  const adapted = await post('/api/arena/round', { stripe: false });
  assert.equal(adapted.generation, 1); // attackers adapt one round after the fix
  assert.ok(adapted.adaptations.length);
  const unchanged = await post('/api/arena/round', { stripe: false });
  assert.equal(unchanged.generation, 1);
  assert.deepEqual(unchanged.adaptations, []);

  const reset = await post('/api/arena/reset');
  assert.deepEqual(reset, { ...initial, obp: { ...initial.obp, publicBanks: ['sandbox.bank'] } });

  const index = await readFile(new URL('../public/story/index.html', import.meta.url), 'utf8').catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  const home = await request('/');
  assert.equal(home.status, index === null ? 404 : 200);
  assert.equal(await home.text(), index ?? 'Not found');

  const lab = await request('/lab');
  assert.equal(lab.status, 200);
  assert.match(lab.headers.get('content-type'), /text\/html/);
  assert.match(await lab.text(), /<h1>The Lab<\/h1>/);
});

test('live HTTP and SSE support session, betting, acting and reset', { timeout: 10000 }, async (t) => {
  const server = createServer({ seed: 7, speed: 50 });
  const streamAbort = new AbortController();
  let send;
  try {
    await once(server.listen(0, '127.0.0.1'), 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    send = (path, options) => fetch(base + path, options);
  } catch (error) {
    if (error.code !== 'EPERM' && error.code !== 'EACCES') throw error;
    t.diagnostic('Sandbox prohibits binding a port. Testing HTTP responses and SSE through the request listener.');
    const handle = server.listeners('request')[0];
    send = (url, { method = 'GET', body, headers = {}, signal } = {}) => new Promise((resolve, reject) => {
      const request = Object.assign(Readable.from(body ? [body] : []), {
        method, url, headers: Object.fromEntries(new Headers(headers)),
      });
      const output = new PassThrough();
      output.writeHead = (status, values) => resolve(new Response(Readable.toWeb(output), {
        status, headers: values,
      }));
      signal?.addEventListener('abort', () => output.destroy(), { once: true });
      handle(request, output).catch(reject);
    });
  }
  t.after(() => {
    streamAbort.abort();
    return new Promise((resolve) => server.close(() => resolve()));
  });
  const stream = await send('/api/stream', { signal: streamAbort.signal });
  assert.match(stream.headers.get('content-type'), /text\/event-stream/);
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  async function nextEvent(predicate = () => true) {
    for (;;) {
      const delimiter = buffer.indexOf('\n\n');
      if (delimiter < 0) {
        const { value, done } = await reader.read();
        assert.equal(done, false, 'SSE ended before the expected event');
        buffer += value;
        continue;
      }
      const frame = buffer.slice(0, delimiter);
      buffer = buffer.slice(delimiter + 2);
      if (!frame.startsWith('data: ')) continue;
      const event = JSON.parse(frame.slice(6));
      assert.deepEqual(Object.keys(event), ['seq', 't', 'type', 'tableId', 'data']);
      if (predicate(event)) return event;
    }
  }

  async function post(path, body = {}, status = 200, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const response = await send(path, { method: 'POST', headers, body: JSON.stringify(body) });
    assert.equal(response.status, status);
    return response.json();
  }

  const hello = await nextEvent();
  assert.equal(hello.type, 'hello');
  assert.equal(hello.data.tables.length, 6);
  assert.equal(hello.data.totals.activePlayers, 38);
  assert.equal((await send('/table')).status, 200);
  assert.deepEqual(await post('/api/speed', { speed: 50 }), { ok: true, speed: 50 });
  assert.deepEqual(await post('/api/reset', { seed: 7 }), { ok: true, seed: 7, speed: 50 });
  const reset = await nextEvent(({ type }) => type === 'reset');
  const snapshot = await nextEvent(({ type }) => type === 'snapshot');
  assert.ok(snapshot.seq > reset.seq);
  const { token, playerId, seat, balance, payment } = await post('/api/session', { name: 'Judge', depositEur: 100 });
  assert.equal(seat, 5);
  assert.equal(balance, 100);
  assert.equal(payment.status, 'simulated');
  const guest = await post('/api/session', { name: 'Guest', depositEur: 50 });
  assert.equal((await post('/api/session', { name: 'Waitlist', depositEur: 50 }, 409)).error, 'table_full');
  const firstCashout = await post('/api/cashout', { amountEur: 12.5 }, 200, guest.token);
  assert.equal(firstCashout.balance, 37.5);
  assert.equal(firstCashout.payment.amountEur, 12.5);
  assert.equal((await post('/api/bet', { amount: 10 }, 409, guest.token)).error, 'not_seated');
  const finalCashout = await post('/api/cashout', {}, 200, guest.token);
  assert.equal(finalCashout.balance, 0);
  assert.equal(finalCashout.payment.amountEur, 37.5);
  assert.equal((await post('/api/action', { action: 'stand' }, 409, token)).error, 'not_your_turn');
  assert.equal((await post('/api/bet', { amount: 1 }, 400, token)).error, 'bad_amount');

  const chooseRound = ({ type, tableId }) => type === 'round_start' && tableId === 't1';
  let acted = false;
  for (let attempt = 0; attempt < 4 && !acted; attempt++) {
    const start = await nextEvent(chooseRound);
    const { roundId } = start.data;
    const bet = await post('/api/bet', { amount: 10 }, 200, token);
    assert.equal(bet.roundId, roundId);
    if (!attempt) assert.equal(bet.balance, 90);
    const dealt = await nextEvent((event) => event.type === 'card' && event.data.roundId === roundId);
    assert.deepEqual(Object.keys(dealt.data), ['roundId', 'to', 'seat', 'handIndex', 'card',
      'faceUp', 'total', 'soft', 'shoe']);
    assert.equal((await post('/api/bet', { amount: 10 }, 409, token)).error, 'not_betting');

    const turn = await nextEvent((event) => event.data.roundId === roundId &&
      (event.type === 'settle' || (event.type === 'turn' && event.data.playerId === playerId)));
    if (turn.type === 'settle') continue;
    assert.equal((await post('/api/action', { action: 'dance' }, 409, token)).error, 'illegal_action');
    const decision = await post('/api/action', { action: 'stand' }, 200, token);
    assert.equal(decision.ok, true);
    assert.ok(decision.thinkMs >= 0);
    const stand = await nextEvent((event) => event.type === 'decision' && event.data.playerId === playerId);
    assert.equal(stand.data.action, 'stand');
    assert.equal(stand.data.timedOut, false);
    assert.equal(stand.data.thinkMs, decision.thinkMs);
    acted = true;
  }
  assert.equal(acted, true);

  const state = await (await send('/api/state')).json();
  assert.equal(state.players.find((player) => player.playerId === playerId).name, 'Judge');
  const truth = await (await send('/admin/truth')).json();
  assert.equal(truth.players.find((player) => player.playerId === playerId).kind, 'api');
  assert.ok(state.players.every((player) => !Object.hasOwn(player, 'kind')));
});
