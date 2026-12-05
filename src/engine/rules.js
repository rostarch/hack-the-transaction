import { anomalyScore, features } from './detector.js';
import { toCents, toEur } from './population.js';

export const DEFAULT_RULES = Object.freeze({
  maxAccountsPerCard: 5, maxAccountsPerDevice: 99, bonusWagerMultiple: 1,
  cashoutHoldOverEur: 2000, maxBetsPerMinute: 120, affordabilityCheckOverEur: 5000,
  anomalyThreshold: 0.95, graphCheck: false,
});

export function prepare(actors) {
  const cards = new Map();
  const devices = new Map();
  for (const { accounts } of actors) {
    for (const { cardFingerprint, deviceId } of accounts) {
      cards.set(cardFingerprint, (cards.get(cardFingerprint) ?? 0) + 1);
      devices.set(deviceId, (devices.get(deviceId) ?? 0) + 1);
    }
  }
  for (const actor of actors) {
    actor.accountsPerCard = Math.max(...actor.accounts.map((account) => cards.get(account.cardFingerprint)));
    actor.accountsPerDevice = Math.max(...actor.accounts.map((account) => devices.get(account.deviceId)));
    actor.anomalyScore = anomalyScore(features(actor, actor.accountsPerCard));
  }
}

export function holds(account, rules) {
  return account.ageHours < 24 && account.cashout > toCents(rules.cashoutHoldOverEur);
}

export async function evaluate(actor, rules, getAffordability, affordability = []) {
  const flaggedBy = [];
  if (actor.accountsPerCard > rules.maxAccountsPerCard) flaggedBy.push('multi_card');
  if (actor.accountsPerDevice > rules.maxAccountsPerDevice) flaggedBy.push('multi_device');
  if (actor.accounts.some((a) => a.bonus && a.cashout && a.wager < rules.bonusWagerMultiple * a.bonus)) {
    flaggedBy.push('bonus_wager');
  }
  if (actor.accounts.some((a) => holds(a, rules))) flaggedBy.push('cashout_hold');
  if (actor.betsPerMinute > rules.maxBetsPerMinute) flaggedBy.push('velocity');
  let failed = false;
  for (const { accountId, deposit } of actor.accounts) {
    if (deposit <= toCents(rules.affordabilityCheckOverEur)) continue;
    const { balanceEur, monthlyIncomeEur, backend } = await getAffordability(accountId);
    const fail = deposit > toCents(balanceEur) + 3 * toCents(monthlyIncomeEur);
    failed ||= fail;
    affordability.push({ accountId, depositEur: toEur(deposit), result: fail ? 'fail' : 'pass',
      balanceEur, monthlyIncomeEur, backend });
  }
  if (failed) flaggedBy.push('affordability');
  if (actor.anomalyScore >= rules.anomalyThreshold) flaggedBy.push('anomaly');
  if (rules.graphCheck && actor.accounts.some((a) =>
    (a.gameLoss > 0 && a.transfer * 10 >= a.gameLoss * 7) ||
    (a.cashout > 0 && a.depositBank !== a.bankAccount && a.wager * 2 < a.deposit * 3))) {
    flaggedBy.push('graph');
  }
  return flaggedBy;
}
