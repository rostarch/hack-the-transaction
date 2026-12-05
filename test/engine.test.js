import test from 'node:test';
import assert from 'node:assert/strict';
import { adapt, buildPaymentSample, DEFAULT_RULES, initialAttackerParams, runRound } from '../src/engine/index.js';
import { population, toEur } from '../src/engine/population.js';

function fakeObp() {
  const accounts = new Map();
  const checked = [];
  return {
    accounts, checked,
    async createAccount(profile) { accounts.set(profile.accountId, profile); },
    async getAffordability(id) {
      assert.ok(accounts.has(id), 'account must exist before its check');
      checked.push(id);
      return { ...accounts.get(id), backend: 'local' };
    },
  };
}

test('default round misses at least half the fraud and reports consistent totals', async () => {
  const obp = fakeObp();
  const { result } = await runRound({ obp });
  const { actors, totals, breaches, falsePositives, graph, affordability } = result;
  assert.equal(actors.length, 75);
  const fraud = actors.filter((a) => a.isFraud);
  const caught = fraud.filter((a) => a.blocked);
  const honest = actors.filter((a) => !a.isFraud);
  const blockedHonest = honest.filter((a) => a.blocked);
  const sumLoss = (rows) => rows.reduce((sum, a) => sum + Math.round(a.lossEur * 100), 0) / 100;
  assert.deepEqual(totals, {
    fraudActors: 15, fraudCaught: caught.length, fraudMissed: fraud.length - caught.length,
    eurLost: sumLoss(fraud.filter((a) => !a.blocked)), eurSaved: sumLoss(caught),
    honestActors: 60, honestBlocked: blockedHonest.length,
    frictionPct: Number((blockedHonest.length / honest.length * 100).toFixed(1)),
  });
  assert.equal(obp.accounts.size, actors.reduce((sum, a) => sum + a.accounts, 0));
  assert.ok(totals.fraudMissed / totals.fraudActors >= 0.5);
  assert.deepEqual(breaches.map((a) => a.actorId), fraud.filter((a) => !a.blocked).map((a) => a.id));
  assert.deepEqual(falsePositives.map((a) => a.actorId), blockedHonest.map((a) => a.id));
  assert.ok(actors.every((a) => a.blocked === Boolean(a.flaggedBy.length)));
  assert.deepEqual(actors.filter((a) => a.flaggedBy.includes('anomaly')).map((a) => a.kind),
    ['card_tester', 'card_tester', 'card_tester']);
  assert.ok(affordability.some((check) => check.result === 'fail'));
  assert.ok(affordability.some((check) => check.result === 'pass'));
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  assert.ok(nodes.size <= 120);
  assert.ok(graph.edges.every((edge) => nodes.has(edge.from) && nodes.has(edge.to)));
  for (const actor of fraud) {
    for (let i = 1; i <= actor.accounts; i++) {
      assert.equal(nodes.get(`acc:${actor.id}-${i}`).flagged, actor.blocked);
    }
  }
  const sample = buildPaymentSample(result);
  assert.equal(sample.length, 7);
  assert.equal(sample.filter((item) => item.pm === 'pm_card_chargeDeclined').length, 2);
  assert.equal(sample.at(-1).captureMethod, 'manual');
  assert.equal(sample.at(-1).amountEur, Math.max(...graph.edges.filter((edge) =>
    edge.type === 'cashout' && nodes.get(edge.from).actorKind === 'whale' && nodes.get(edge.from).flagged)
    .map((edge) => edge.amountEur)));
});

test('applying all suggestions catches at least 80% with at most 5% friction, then adaptation yields breaches', async () => {
  const { result: first, attackerParams } = await runRound({ obp: fakeObp() });
  const rules = { ...first.rules };
  for (const suggestion of first.suggestions) rules[suggestion.ruleKey] = suggestion.to;
  const { result: hardened } = await runRound({ round: 1, generation: 0, rules, attackerParams, obp: fakeObp() });
  assert.ok(hardened.totals.fraudCaught / hardened.totals.fraudActors >= 0.8);
  assert.ok(hardened.totals.frictionPct <= 5);
  const next = adapt(attackerParams, hardened, rules);
  assert.ok(next.adaptations.length >= 1);
  assert.deepEqual(attackerParams, initialAttackerParams());
  const { result: adapted } = await runRound({ round: 3, generation: 1, rules,
    attackerParams: next.attackerParams, obp: fakeObp() });
  assert.ok(adapted.breaches.length >= 1);
  assert.ok(adapted.breaches.some((a) => !hardened.breaches.some((b) => b.kind === a.kind)));
});

test('equality does not trigger velocity, card sharing, cash-out holds or affordability checks', async () => {
  const attackerParams = initialAttackerParams();
  const actors = population(1, 0, attackerParams);
  const bot = actors.find((a) => a.kind === 'bot');
  const whale = actors.find((a) => a.kind === 'whale');
  const account = whale.accounts[0];
  const obp = fakeObp();
  const rules = { ...DEFAULT_RULES, maxBetsPerMinute: bot.betsPerMinute, maxAccountsPerCard: 4,
    cashoutHoldOverEur: toEur(account.cashout), affordabilityCheckOverEur: toEur(account.deposit) };
  const { result } = await runRound({ rules, attackerParams, obp });
  const flags = (id) => result.actors.find((a) => a.id === id).flaggedBy;
  assert.ok(!flags(bot.id).includes('velocity'));
  assert.ok(!flags('A01').includes('multi_card'));
  assert.ok(!flags(whale.id).includes('cashout_hold'));
  assert.ok(!obp.checked.includes(account.accountId));
});

test('a repeated seed and rules yield identical totals and result', async () => {
  const options = { round: 4, generation: 2, attackerParams: initialAttackerParams(), rules: DEFAULT_RULES };
  const first = await runRound({ ...options, obp: fakeObp() });
  const second = await runRound({ ...options, obp: fakeObp() });
  assert.deepEqual(first, second);
});
