const hands = 80;
const humanCount = 40;

const variants = [
  { type: 'card_counter', ramp: 6, spread: 0.13, mistakes: 0.01, cashoutMs: 120_000 },
  { type: 'bet_ramp', ramp: 5, spread: 0.39, mistakes: 0.02, cashoutMs: 120_000 },
  { type: 'jitter_timing', ramp: 3, spread: 0.27, mistakes: 0.01, cashoutMs: 120_000 },
  { type: 'humanlike', ramp: 2.4, spread: 0.56, mistakes: 0.12, cashoutMs: 120_000 },
  { type: 'fast_cashout', ramp: 2.8, spread: 0.49, mistakes: 0.09, cashoutMs: 9_000, otherBank: true },
];

export function initialAttackers() {
  return variants.map((attacker) => ({ ...attacker }));
}

function simulate(rng, { ramp = 1, spread, mistakes, cashoutMs, otherBank }) {
  const bets = [];
  const times = [];
  const decisions = [];
  const median = rng.int(1800, 4000);
  const sigma = Math.sqrt(Math.log1p(spread ** 2));
  for (let hand = 0; hand < hands; hand++) {
    const count = rng.int(-4, 4);
    const amount = Math.round(rng.int(10, 25) * (count >= 2 ? ramp : 1));
    bets.push({ count, amount });
    times.push(rng.lognormal(median, sigma));
    decisions.push(rng.next() >= mistakes);
  }
  return {
    hands, bets, times, decisions,
    minBet: Math.min(...bets.map(({ amount }) => amount)),
    payoutBankId: otherBank ? 'lumenneo01' : 'houseedge01',
    fastCashout: cashoutMs <= 60_000 ? { netCents: 50_000, elapsed: cashoutMs } : undefined,
  };
}

export function createCohort(rng, attackers, features, opts = {}) {
  const humans = Array.from({ length: humanCount }, (_, index) => simulate(rng.child('human-' + index), {
    mistakes: rng.int(10, 18) / 100,
    spread: rng.int(48, 85) / 100,
    otherBank: rng.int(1, 50) === 1,
  }));
  const rates = humans.map(({ decisions }) => decisions.filter(Boolean).length / decisions.length)
    .sort((a, b) => a - b);
  const typical = (rates[19] + rates[20]) / 2;
  const scale = 0.5 + (Number.isFinite(opts.aggressiveness) ? opts.aggressiveness : 0.5);
  const n = Math.max(1, Math.min(40, Math.trunc(opts.bots ?? attackers.length)));
  const pool = n === attackers.length ? attackers
    : Array.from({ length: n }, (_, i) => attackers[i % attackers.length]);

  return {
    humans: humans.map((human) => features(human, typical)),
    attackers: pool.map((attacker, index) => ({
      type: attacker.type,
      features: features(simulate(
        rng.child(n === attackers.length ? attacker.type : attacker.type + '-' + index),
        scale === 1 ? attacker : { ...attacker, ramp: attacker.ramp * scale },
      ), typical),
    })),
  };
}

const adaptations = {
  card_counter: ['ramp', -0.15, 3.2, 'Reduced the bet ramp'],
  bet_ramp: ['ramp', -0.15, 2.8, 'Reduced the bet ramp'],
  jitter_timing: ['spread', 0.01, 0.37, 'Added timing jitter'],
  humanlike: ['mistakes', 0.005, 0.16, 'Made more deliberate mistakes'],
  fast_cashout: ['cashoutMs', 4500, 81_000, 'Waited longer to cash out'],
};

export function adapt(attacker) {
  const [key, increment, bound, description] = adaptations[attacker.type];
  const value = Number(attacker[key].toFixed(3));
  if (value === bound) return null;
  attacker[key] = increment > 0 ? Math.min(bound, value + increment) : Math.max(bound, value + increment);
  return description;
}
