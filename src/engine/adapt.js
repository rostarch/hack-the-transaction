import { toCents, toEur } from './population.js';

export function adapt(attackerParams, lastResult, rules) {
  const next = structuredClone(attackerParams);
  const adaptations = [];
  const blockers = new Map();
  for (const { isFraud, kind, flaggedBy } of lastResult?.actors ?? []) {
    if (!isFraud) continue;
    if (!blockers.has(kind)) blockers.set(kind, new Set());
    for (const flag of flaggedBy) blockers.get(kind).add(flag);
  }

  function change(kind, param, to, reason) {
    const from = next[kind][param];
    if (from === to) return;
    next[kind][param] = to;
    adaptations.push({ kind, param, from, to, reason });
  }

  for (const [kind, flags] of blockers) {
    for (const flag of flags) {
      switch (flag) {
        case 'velocity':
          if (kind === 'bot') change(kind, 'betsPerMinute', Math.min(next[kind].betsPerMinute,
            Math.max(0, rules.maxBetsPerMinute - 10)), `Blocked by velocity (max ${rules.maxBetsPerMinute})`);
          break;
        case 'multi_card':
          if (kind === 'bonus_abuser') change(kind, 'accountsPerCard', Math.max(1,
            Math.min(next[kind].accountsPerCard, Math.floor(rules.maxAccountsPerCard))), 'Blocked by card sharing');
          break;
        case 'multi_device':
          if (kind === 'bonus_abuser') change(kind, 'sharedDevice', false, 'Blocked by device sharing');
          break;
        case 'bonus_wager':
          if (kind === 'bonus_abuser') change(kind, 'wagerMultiple', rules.bonusWagerMultiple + 0.01,
            'Blocked by minimum bonus wager');
          break;
        case 'affordability':
          if (kind === 'launderer') {
            change(kind, 'depositCapEur', toEur(Math.max(180000, toCents(rules.affordabilityCheckOverEur) - 1)),
              'Blocked by affordability');
            change(kind, 'wagerMultiple', 1.51, 'Increase wagering after the affordability block');
          }
          break;
        case 'graph':
          if (kind === 'chip_dumper') change(kind, 'partnerShare', 0.69, 'Blocked by concentrated game transfers');
          if (kind === 'launderer') change(kind, 'wagerMultiple', 1.51, 'Blocked by the cash-out destination check');
          break;
        case 'anomaly':
          if (kind === 'card_tester') {
            change(kind, 'depositCount', 3, 'Blocked by anomalous deposit activity');
            change(kind, 'declinedRatio', 0, 'Blocked by anomalous decline rate');
          }
          if (kind === 'bot') change(kind, 'winRate', 0.55, 'Blocked by anomalous play');
          break;
      }
    }
  }
  return { attackerParams: next, adaptations };
}
