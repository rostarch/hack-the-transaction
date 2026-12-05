import test from 'node:test';
import assert from 'node:assert/strict';
import { stripeMode, runPaymentSample } from '../src/payments/stripe.js';
import * as obp from '../src/payments/obp.js';

test('stripe off without key -> skipped, no throw', async () => {
  const saved = process.env.STRIPE_SECRET_KEY; delete process.env.STRIPE_SECRET_KEY;
  assert.equal(stripeMode(), 'off');
  const r = await runPaymentSample([{ label: 'x', kind: 'deposit', pm: 'pm_card_visa', amountEur: 5 }]);
  assert.equal(r[0].status, 'skipped');
  if (saved) process.env.STRIPE_SECRET_KEY = saved;
});
test('live key refused', () => {
  const saved = process.env.STRIPE_SECRET_KEY; process.env.STRIPE_SECRET_KEY = 'sk_live_abc';
  assert.equal(stripeMode(), 'off');
  if (saved) process.env.STRIPE_SECRET_KEY = saved; else delete process.env.STRIPE_SECRET_KEY;
});
test('obp local affordability shape', async () => {
  await obp.createAccount({ accountId: 'T-1', owner: 'T', balanceEur: 1000, monthlyIncomeEur: 2500 });
  const a = await obp.getAffordability('T-1');
  assert.equal(a.balanceEur, 1000); assert.equal(a.monthlyIncomeEur, 2500);
  assert.deepEqual(await obp.getAffordability('nope'), { balanceEur: 0, monthlyIncomeEur: 0, backend: a.backend });
});
