import { createRng } from '../casino/rng.js';
import { DEFAULT_WEIGHTS, detectorFeatures, scoreFeatures } from '../detector/scoring.js';
import { adapt, createCohort, initialAttackers } from './cohort.js';

const weightIds = {
  betCount: 'bet_count',
  accuracy: 'accuracy',
  timing: 'timing',
  fastCashout: 'fast_cashout',
  payoutBank: 'payout_bank',
};

const weightLabels = {
  betCount: 'bet-count weight',
  accuracy: 'accuracy weight',
  timing: 'timing weight',
  fastCashout: 'fast cash-out weight',
  payoutBank: 'payout-bank weight',
  sensitivity: 'sensitivity',
};
const attackerBehavior = {
  card_counter: 'The card counter raised bets when the shoe was favorable',
  bet_ramp: 'The bet ramp variant increased bets on hot shoes',
  jitter_timing: 'The timing jitter variant varied response times',
  humanlike: 'The humanlike variant made deliberate strategy mistakes',
  fast_cashout: 'The fast cash-out variant requested a payout after a large win',
};

// Uncaught sessions carry illustrative exposure, in cents. A false alarm
// costs more than the maximum round exposure for this synthetic cohort.
const exposureCents = [50_000, 40_000, 35_000, 25_000, 50_000];
const frictionPenaltyCents = 250_000;
const unchanged = 'No improvement found — kept the current rules';

export function toDetectorConfig({ weights, sensitivity }) {
  return {
    weights: Object.fromEntries(Object.entries(weightIds).map(([key, id]) => [id, weights[key]])),
    sensitivity,
  };
}

function initialConfig() {
  return {
    weights: Object.fromEntries(Object.entries(weightIds).map(([key, id]) => [key, DEFAULT_WEIGHTS[id]])),
    sensitivity: 0.5,
  };
}

function mutate(config, rng) {
  const key = rng.pick([...Object.keys(weightIds), 'sensitivity']);
  const candidate = structuredClone(config);
  const settings = key === 'sensitivity' ? candidate : candidate.weights;
  const from = settings[key];
  const direction = from === 1 ? -1 : from === 0 ? 1 : rng.pick([-1, 1]);
  const to = Math.max(0, Math.min(1, Math.round(from * 100 + direction * rng.int(5, 40)) / 100));
  settings[key] = to;
  return { candidate, detail: (to > from ? 'raised ' : 'lowered ') + weightLabels[key] + ' from ' + from + ' to ' + to };
}

export function createLab({ features = detectorFeatures, score = scoreFeatures, publish = () => {}, seed = 7 } = {}) {
  let rng;
  let round;
  let config;
  let attackers;
  let best;
  let last;
  let timer;
  let autoTune = false;
  let applyConfig;
  const rounds = [];

  function evaluate(cohort, settings) {
    const scoring = toDetectorConfig(settings);
    const humansFlagged = cohort.humans.filter((entry) => score(entry, scoring).score >= 70).length;
    const caught = cohort.attackers.map(({ features }) => score(features, scoring).score >= 85);
    const exposure = caught.reduce((total, hit, index) => total + (hit ? 0 : exposureCents[index]), 0);
    return {
      caught,
      objective: exposure + frictionPenaltyCents * humansFlagged,
      metrics: {
        caughtPct: caught.filter(Boolean).length / caught.length * 100,
        falsePosPct: humansFlagged / cohort.humans.length * 100,
        exposureEur: exposure / 100,
      },
    };
  }

  function store(result, change, adaptCaught) {
    best = { ...config, ...result.metrics };
    last = {
      round, seed, ...best,
      attackers: attackers.map((attacker, index) => ({
        type: attacker.type,
        caught: result.caught[index],
        adapted: adaptCaught && result.caught[index] ? adapt(attacker) : null,
      })),
      change,
    };
    rounds.push(last);
    if (rounds.length > 500) rounds.shift();
  }

  function initialize(nextSeed) {
    seed = nextSeed;
    rng = createRng(seed);
    round = 0;
    config = initialConfig();
    attackers = initialAttackers();
    rounds.length = 0;
    const cohort = createCohort(rng.child('cohort'), attackers, features);
    store(evaluate(cohort, config), 'Started with the default detector rules', false);
  }

  function state() {
    return structuredClone({ running: Boolean(timer), round, seed, autoTune, best, last });
  }

  function step() {
    round++;
    // Use the same seeded sample for both configs, and keep the sample
    // stable across rounds so changes in attacker behavior show through.
    const cohort = createCohort(rng.child('cohort'), attackers, features);
    const baseline = evaluate(cohort, config);
    const { candidate, detail } = mutate(config, rng);
    const trial = evaluate(cohort, candidate);
    const improved = trial.objective < baseline.objective;
    let change = unchanged;
    if (improved) {
      config = candidate;
      const newlyCaught = cohort.attackers.find((_, index) => trial.caught[index] && !baseline.caught[index]);
      change = newlyCaught
        ? attackerBehavior[newlyCaught.type] + ', so the detector ' + detail + '.'
        : 'To reduce false alarms on human play, the detector ' + detail + '.';
    }
    store(improved ? trial : baseline, change, true);
    if (improved && autoTune) applyConfig?.(structuredClone(config));
    publish('lab_round', null, structuredClone(last));
    return structuredClone(last);
  }

  initialize(seed);
  return {
    start() {
      timer ??= setInterval(step, 1500).unref();
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
    step,
    state,
    history(limit = 200) {
      const size = Math.max(0, Math.min(500, Math.trunc(limit)));
      return structuredClone(size ? rounds.slice(-size) : []);
    },
    reset(nextSeed = seed) {
      initialize(nextSeed);
      publish('lab_round', null, structuredClone(last));
      return { ok: true, seed };
    },
    setAutoTune(on, apply = applyConfig) {
      autoTune = on;
      applyConfig = apply;
      return { ok: true, autoTune };
    },
  };
}
