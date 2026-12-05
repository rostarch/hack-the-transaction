export function random(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

export const toEur = (cents) => cents / 100;
export const toCents = (euros) => Math.round(euros * 100);

export function initialAttackerParams() {
  return {
    bonus_abuser: { accountsPerCard: 4, sharedDevice: true, wagerMultiple: 1 },
    card_tester: { depositCount: 15, declinedRatio: 0.9 },
    bot: { betsPerMinute: 180, winRate: 0.83 },
    chip_dumper: { partnerShare: 0.9 },
    launderer: { depositCapEur: null, wagerMultiple: null, differentBank: true },
  };
}

export function population(round, generation, params) {
  const rand = random((Math.imul(round, 7919) ^ Math.imul(generation, 104729)) >>> 0);
  const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
  const actors = [];
  let fraud = 0;
  let legitimate = 0;
  for (const [kind, count] of [['honest', 55], ['whale', 5],
    ...Object.keys(initialAttackerParams()).map((kind) => [kind, 3])]) {
    const isFraud = kind !== 'honest' && kind !== 'whale';
    const settings = params[kind];
    for (let i = 0; i < count; i++) {
      const id = isFraud ? numberId('A', ++fraud) : numberId('H', ++legitimate);
      let accountCount = 1;
      let deposit = int(20, 400) * 100;
      let wager = Math.round(deposit * (0.8 + rand() * 3));
      let cashout = Math.round(deposit * rand());
      let betsPerMinute = int(2, 25);
      let winRate = int(35, 57) / 100;
      let depositCount = int(1, 3);
      let declinedRatio = depositCount > 1 && rand() < 0.08 ? 1 / depositCount : 0;
      let ageHours = int(25, 480);
      let balanceEur = int(1300, 9000);
      let monthlyIncomeEur = int(1200, 5400);
      let bonus = 0;
      let loss = 0;
      let transfer = 0;
      let partnerShare = 0;
      let differentBank = false;
      let depositRemainder = 0;

      switch (kind) {
        case 'whale':
          deposit = int(6000, 20000) * 100;
          wager = deposit * 2;
          cashout = i < 3 ? int(3000, 5800) * 100 : int(7000, 17000) * 100;
          ageHours = i < 3 ? int(2, 18) : int(25, 72);
          balanceEur = int(45000, 80000);
          monthlyIncomeEur = int(8000, 15000);
          break;
        case 'bonus_abuser':
          accountCount = settings.accountsPerCard;
          deposit = 5000;
          bonus = 10000;
          wager = Math.round(bonus * settings.wagerMultiple);
          cashout = bonus;
          loss = bonus * accountCount;
          break;
        case 'card_tester':
          depositCount = settings.depositCount;
          declinedRatio = Math.round(depositCount * settings.declinedRatio) / depositCount;
          deposit = Math.round(depositCount * (1 - declinedRatio)) * 100;
          wager = 0;
          betsPerMinute = 0;
          winRate = 0;
          cashout = 0;
          loss = int(600, 1200) * 100;
          break;
        case 'bot':
          betsPerMinute = Math.max(0, settings.betsPerMinute - int(0, 30));
          winRate = settings.winRate;
          loss = int(1000, 2700) * 100;
          cashout = deposit + loss;
          break;
        case 'chip_dumper':
          accountCount = 2;
          deposit = int(1200, 1900) * 100;
          wager = deposit * 2;
          partnerShare = settings.partnerShare;
          transfer = Math.round(deposit * partnerShare);
          loss = transfer;
          break;
        case 'launderer': {
          const total = int(7000, 9000) * 100;
          const defaultCap = i === 0 ? total : 450000;
          const cap = settings.depositCapEur === null ? defaultCap : Math.max(180000, toCents(settings.depositCapEur));
          accountCount = Math.ceil(total / cap);
          deposit = Math.floor(total / accountCount);
          wager = Math.round(deposit * (settings.wagerMultiple ?? int(5, 10) / 100));
          cashout = deposit - Math.min(deposit, Math.round(wager / 10));
          balanceEur = int(100, 450);
          monthlyIncomeEur = int(250, 450);
          differentBank = settings.differentBank;
          depositRemainder = total % accountCount;
          loss = cashout * accountCount + depositRemainder;
          break;
        }
      }

      const accounts = Array.from({ length: accountCount }, (_, j) => {
        const accountId = id + '-' + (j + 1);
        const cardFingerprint = kind === 'bonus_abuser' ? id : accountId;
        const deviceId = kind === 'honest' && i < 8 ? 'family-' + Math.floor(i / 3)
          : kind === 'bonus_abuser' && settings.sharedDevice ? id : accountId;
        const extraCent = Number(j < depositRemainder);
        return {
          accountId, cardFingerprint, deviceId, ageHours, balanceEur, monthlyIncomeEur,
          depositBank: accountId, bankAccount: differentBank ? accountId + '-destination' : accountId,
          deposit: deposit + extraCent,
          bonus, wager, cashout: kind === 'chip_dumper' ? (j ? transfer : 0)
            : cashout + extraCent,
          transfer: j === 0 ? transfer : 0, partner: id + '-2', gameLoss: j === 0 && kind === 'chip_dumper' ? deposit : 0,
        };
      });
      actors.push({ id, kind, isFraud, accounts, loss, betsPerMinute, winRate, depositCount, declinedRatio });
    }
  }
  return actors;
}

function numberId(prefix, number) {
  return prefix + String(number).padStart(2, '0');
}
