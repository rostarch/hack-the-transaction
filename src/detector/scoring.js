const playWeight = (samples) => samples / (samples + 12);
const clamp = (value) => Math.min(1, Math.max(0, value));
const percent = (value) => Math.round(value * 100) + '%';

export const DEFAULT_WEIGHTS = Object.freeze({
  bet_count: 0.55, accuracy: 0.62, timing: 0.76, fast_cashout: 0.2, payout_bank: 0.35,
});

function correlation(bets, minimum) {
  if (bets.length < 2) return 0;
  const meanBet = bets.reduce((sum, { amount }) => sum + amount / minimum, 0) / bets.length;
  const meanCount = bets.reduce((sum, { count }) => sum + count, 0) / bets.length;
  let covariance = 0;
  let betVariance = 0;
  let countVariance = 0;
  for (const { amount, count } of bets) {
    const x = amount / minimum - meanBet;
    const y = count - meanCount;
    covariance += x * y;
    betVariance += x * x;
    countVariance += y * y;
  }
  return betVariance && countVariance ? covariance / Math.sqrt(betVariance * countVariance) : 0;
}

// Ratio of average bet when the deck is hot (TC >= 2) vs neutral/cold (TC <= 0). Robust to long flat-bet stretches.
function heatRatio(bets) {
  const hot = bets.filter((b) => b.count >= 2).map((b) => b.amount), cold = bets.filter((b) => b.count <= 0).map((b) => b.amount);
  if (hot.length < 4 || cold.length < 8) return { ratio: 1, hot: hot.length };
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  return { ratio: avg(hot) / avg(cold), hot: hot.length };
}

function timingSpread(times) {
  const mean = times.reduce((sum, time) => sum + time, 0) / times.length;
  const variance = times.reduce((sum, time) => sum + (time - mean) ** 2, 0) / times.length;
  return mean > 0 ? Math.sqrt(variance) / mean : Infinity;
}

export function detectorFeatures(player, typical) {
  const { hands } = player;
  const r = correlation(player.bets, player.minBet);
  const rate = player.decisions.filter(Boolean).length / player.decisions.length;
  const spread = timingSpread(player.times);
  const signals = [];
  function add(id, label, detail, strength, weight = playWeight(hands)) {
    if (strength > 0 && weight) signals.push({ id, label, detail, strength, weight });
  }

  const heat = heatRatio(player.bets);
  add('bet_count', 'Bets big only when the deck favours him',
    'bets ' + heat.ratio.toFixed(1) + '× more when the deck is hot (' + heat.hot + ' hot hands, r = ' + r.toFixed(2) + ')',
    Math.max(clamp((heat.ratio - 1.6) / 1.8), player.bets.length >= 40 ? clamp((r - 0.35) / 0.4) : 0));
  add('accuracy', 'Plays like a textbook: ' + percent(rate) + ' perfect',
    percent(rate) + ' vs typical ' + percent(typical),
    player.decisions.length >= 30 ? clamp((rate - Math.max(typical, 0.88) - 0.03) / 0.06) : 0,
    playWeight(Math.min(hands, player.decisions.length)));
  add('timing', 'Reacts like a metronome',
    'decision times vary ±' + percent(spread) + ' (humans ±60%)',
    player.times.length >= 2 ? clamp((0.35 - spread) / 0.25) : 0,
    playWeight(Math.min(hands, player.times.length)));

  const paymentWeight = hands < 20 ? 0.5 : 1;
  const sourceBank = player.depositBankId ?? 'houseedge01';
  const payoutBank = player.payoutBankId;
  add('payout_bank', 'Cashes out to a different bank than he paid from',
    'Deposit source: ' + sourceBank + ', payout destination: ' + payoutBank,
    payoutBank && payoutBank !== sourceBank ? 0.7 : 0, paymentWeight);
  if (player.fastCashout) {
    const { netCents, elapsed } = player.fastCashout;
    add('fast_cashout', 'Requests a cash-out soon after a big win',
      'Cash-out after a €' + (netCents / 100) + ' net round win (' + Math.round(elapsed / 1000) + ' game seconds)',
      1, paymentWeight);
  }
  return { hands, signals };
}

export function scoreFeatures({ hands, signals }, { weights = DEFAULT_WEIGHTS, sensitivity = 0.5 } = {}) {
  let survival = 1;
  const reasons = [];
  for (const { id, label, detail, strength, weight } of signals) {
    if (!weights[id]) continue;
    const contribution = strength * weight * weights[id];
    survival *= 1 - contribution;
    reasons.push({ id, label, detail, strength, contribution });
  }
  // Calibrate once enough play has been observed, including across cold shoes.
  const calibration = 1 + 0.32 * clamp((hands - 20) / 40);
  const raw = 100 * (1 - survival ** calibration);
  const score = Math.min(hands < 15 ? 69 : 100, Math.round(raw * 4 ** (2 * sensitivity - 1)));
  reasons.sort((a, b) => b.contribution - a.contribution);
  return { score, reasons: reasons.map(({ id, label, detail, strength }) => ({ id, label, detail, strength })) };
}
