import { toEur } from './population.js';

const eur = (cents) => '€' + toEur(cents).toLocaleString('en-IE', { maximumFractionDigits: 2 });

export function explainBreach(actor, rules) {
  const { id, accounts, loss, betsPerMinute, winRate, depositCount, declinedRatio } = actor;
  const [a] = accounts;
  switch (actor.kind) {
    case 'bonus_abuser':
      return `${id} opened ${actor.accountsPerCard} accounts on one card (limit ${rules.maxAccountsPerCard}) and cashed out ${eur(loss)} after wagering ${(a.wager / a.bonus).toFixed(2)}× the bonus.`;
    case 'card_tester':
      return `${id} made ${depositCount} small deposit attempts, ${Math.round(depositCount * declinedRatio)} declined. Anomaly score ${actor.anomalyScore.toFixed(3)} (threshold ${rules.anomalyThreshold}).`;
    case 'bot':
      return `${id} placed ${betsPerMinute} bets/min (limit ${rules.maxBetsPerMinute}) with a ${Math.round(winRate * 100)}% win rate and won ${eur(loss)}.`;
    case 'chip_dumper':
      return `${id} transferred ${eur(a.transfer)} of ${eur(a.gameLoss)} in losses to partner ${a.partner}, which cashed out. Graph check is ${rules.graphCheck ? 'on' : 'off'}.`;
    case 'launderer': {
      const deposit = accounts.reduce((sum, account) => sum + account.deposit, 0);
      const wager = accounts.reduce((sum, account) => sum + account.wager, 0);
      const destination = a.depositBank === a.bankAccount ? 'the source bank account' : 'a different bank account';
      return `${id} deposited ${eur(deposit)} across ${accounts.length} account(s), wagered ${eur(wager)} (${(wager / deposit).toFixed(2)}×), and cashed out to ${destination}.`;
    }
  }
}

export function explainFalsePositive(actor, rules, flags, affordability) {
  const a = actor.accounts[0];
  const check = affordability.find((entry) => entry.accountId === a.accountId);
  const details = {
    cashout_hold: `account ${a.ageHours}h old had a ${eur(a.cashout)} cash-out held (limit €${rules.cashoutHoldOverEur})`,
    multi_card: `shared a card across ${actor.accountsPerCard} accounts (limit ${rules.maxAccountsPerCard})`,
    multi_device: `shared a device across ${actor.accountsPerDevice} accounts (limit ${rules.maxAccountsPerDevice})`,
    velocity: `placed ${actor.betsPerMinute} bets/min (limit ${rules.maxBetsPerMinute})`,
    anomaly: `scored ${actor.anomalyScore.toFixed(3)} for anomaly (threshold ${rules.anomalyThreshold})`,
    affordability: check && `deposited €${check.depositEur} with €${check.balanceEur} balance and €${check.monthlyIncomeEur} monthly income`,
  };
  return `${actor.id} (legitimate ${actor.kind}) ${flags.map((flag) => details[flag]).join(', ')}.`;
}
