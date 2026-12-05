import { toEur } from './population.js';
import { evaluate, holds } from './rules.js';

export async function suggest(actors, flags, rules, getAffordability) {
  const suggestions = [];
  const missed = actors.filter((a) => a.isFraud && !flags.get(a.id).length);
  const honest = actors.filter((a) => !a.isFraud);
  const highestHonestVelocity = Math.max(...honest.map((a) => a.betsPerMinute));
  const heldWhales = honest.filter((a) => a.kind === 'whale' && flags.get(a.id).includes('cashout_hold'));
  const missedLaunderers = missed.filter((a) => a.kind === 'launderer');
  const candidates = [
    ['maxAccountsPerCard', Math.max(...honest.map((a) => a.accountsPerCard), 2),
      'Catch missed actors sharing a card across several accounts'],
    ['graphCheck', true, 'Check for chip dumping and cash-outs to a different bank'],
    ['maxBetsPerMinute', highestHonestVelocity, 'Catch missed actors betting faster than the fastest honest player'],
  ];
  if (heldWhales.length) {
    const heldAmounts = heldWhales.flatMap((a) => a.accounts.filter((account) => holds(account, rules)));
    candidates.push(['cashoutHoldOverEur', toEur(Math.max(...heldAmounts.map((a) => a.cashout))),
      'Release the cash-out holds on legitimate whales in this round']);
  }
  if (missedLaunderers.length) {
    const smallestDeposit = Math.min(...missedLaunderers.flatMap((a) => a.accounts.map((account) => account.deposit)));
    candidates.push(['affordabilityCheckOverEur', toEur(smallestDeposit - 1),
      'Check affordability on the deposits of missed launderers']);
  }

  for (const [ruleKey, to, reason] of candidates) {
    const from = rules[ruleKey];
    if (from === to || (ruleKey !== 'graphCheck' && ruleKey !== 'cashoutHoldOverEur' && to > from)) continue;
    let caught = 0;
    let honestAffected = 0;
    for (const actor of actors) {
      const wasBlocked = Boolean(flags.get(actor.id).length);
      const blocked = Boolean((await evaluate(actor, { ...rules, [ruleKey]: to }, getAffordability)).length);
      if (actor.isFraud) caught += Number(blocked) - Number(wasBlocked);
      else honestAffected += Number(blocked) - Number(wasBlocked);
    }
    if (caught < 0 || honestAffected > 0 || (!caught && !honestAffected)) continue;
    suggestions.push({ id: 'S' + (suggestions.length + 1), ruleKey, from, to, reason,
      expectedImpact: `+${caught} caught, ${Math.abs(honestAffected)} honest ${honestAffected < 0 ? 'released' : 'affected'}` });
  }
  return suggestions;
}
