import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Readable } from 'node:stream';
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

  const initial = await get('/api/state');
  assert.deepEqual(initial, {
    round: 0, generation: 0, rules: DEFAULT_RULES, defaultRules: DEFAULT_RULES,
    obp: { backend: 'local', label: status.label, publicBanks: [] }, stripe: { mode: 'off' }, last: null,
  });
  assert.deepEqual((await get('/api/state')).obp.publicBanks, ['sandbox.bank']);
  assert.equal(bankListCalls, 1);
  assert.deepEqual(await get('/admin/obp'), status);

  const first = await post('/api/round', { stripe: false });
  assert.equal(first.round, 1);
  assert.equal(first.actors.length, 75);
  assert.deepEqual(first.payments, []);
  assert.equal(paymentsCalls, 0);
  assert.deepEqual((await get('/api/state')).last, first);

  const suggestion = first.suggestions.find((entry) => entry.id === 'S1');
  const applied = await post('/api/rules', { suggestionId: 'S1' });
  assert.equal(applied.rules[suggestion.ruleKey], suggestion.to);
  assert.deepEqual(await post('/api/rules', { suggestionId: 'S1' }), applied);
  assert.match((await post('/api/rules', { suggestionId: 'unknown' }, 400)).error, /suggestion/i);
  assert.ok((await post('/api/rules', { patch: { graphCheck: 'yes' } }, 400)).error);
  assert.equal((await post('/api/rules', { patch: { graphCheck: true } })).rules.graphCheck, true);
  const next = await post('/api/round');
  assert.equal(next.generation, 0); // replay: same attackers vs new rules
  assert.deepEqual(next.adaptations, []);
  assert.equal(paymentsCalls, 1);
  assert.equal(next.payments.length, 7);
  assert.ok(next.payments.every((payment) => payment.status === 'skipped'));
  const adapted = await post('/api/round', { stripe: false });
  assert.equal(adapted.generation, 1); // attackers adapt one round after the fix
  assert.ok(adapted.adaptations.length);
  const unchanged = await post('/api/round', { stripe: false });
  assert.equal(unchanged.generation, 1);
  assert.deepEqual(unchanged.adaptations, []);

  const reset = await post('/api/reset');
  assert.deepEqual(reset, { ...initial, obp: { ...initial.obp, publicBanks: ['sandbox.bank'] } });

  const index = await readFile(new URL('../public/index.html', import.meta.url), 'utf8').catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  const home = await request('/');
  assert.equal(home.status, index === null ? 404 : 200);
  assert.equal(await home.text(), index ?? 'Not found');
});
