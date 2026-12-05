import { toEur } from './population.js';
import { holds } from './rules.js';

const samples = new WeakMap();

export function recordPaymentSample(result, actors) {
  const items = actors.filter((a) => a.kind === 'honest').slice(0, 3).map((a) => ({
    label: 'deposit ' + a.id, kind: 'deposit', amountEur: toEur(a.accounts[0].deposit), pm: 'pm_card_visa',
  }));
  for (const [i, a] of actors.filter((a) => a.kind === 'card_tester').entries()) {
    items.push({ label: 'card test ' + a.id, kind: 'card_test', amountEur: 1,
      pm: i < 2 ? 'pm_card_chargeDeclined' : 'pm_card_radarBlock' });
  }
  const accounts = actors.flatMap((a) => a.accounts).sort((a, b) => b.cashout - a.cashout);
  const whales = new Set(actors.filter((a) => a.kind === 'whale').flatMap((a) => a.accounts));
  const sample = accounts.find((a) => holds(a, result.rules)) ?? accounts.find((a) => whales.has(a));
  items.push({ label: 'cash-out hold ' + sample.accountId, kind: 'cashout_hold',
    amountEur: toEur(sample.cashout), pm: 'pm_card_visa', captureMethod: 'manual' });
  samples.set(result, items);
}

export function buildPaymentSample(result) {
  return structuredClone(samples.get(result) ?? []);
}
