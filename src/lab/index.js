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
  return { candidate, key, from, to, detail: weightLabels[key] + ' ' + from + '→' + to };
}

const attackerMove = {
  card_counter: 'bots raised bets on a hot shoe',
  bet_ramp: 'bots ramped bets on hot shoes',
  jitter_timing: 'bots randomised bet timing',
  humanlike: 'bots added deliberate mistakes',
  fast_cashout: 'bots cashed out right after a win',
};

export function createLab({ features = detectorFeatures, score = scoreFeatures, publish = () => {}, seed = 7 } = {}) {
  let rng;
  let round;
  let config;
  let attackers;
  let best;
  let last;
  let timer;
  let wantedRunning = false;
  let autoTune = false;
  let applyConfig;
  let roundsPerSec = 1000 / 1500;
  let simOpts = { aggressiveness: 0.5, bots: 5, falseAlarmTarget: 100 };
  const rounds = [];

  function evaluate(cohort, settings) {
    const scoring = toDetectorConfig(settings);
    const humansFlagged = cohort.humans.filter((entry) => score(entry, scoring).score >= 70).length;
    const caught = cohort.attackers.map(({ features }) => score(features, scoring).score >= 85);
    const exposure = caught.reduce((total, hit, index) => total + (hit ? 0 : exposureCents[index % exposureCents.length]), 0);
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
    const cohort = createCohort(rng.child('cohort'), attackers, features, simOpts);
    store(evaluate(cohort, config), 'Started with the default detector rules', false);
  }

  function state() {
    return structuredClone({
      running: Boolean(timer), round, seed, autoTune, best, last,
      opts: { roundsPerSec, ...simOpts },
    });
  }

  function arm() {
    clearInterval(timer);
    timer = undefined;
    if (!wantedRunning) return;
    const ms = Math.max(250, Math.round(1000 / Math.max(0.25, Math.min(5, roundsPerSec))));
    timer = setInterval(step, ms).unref();
  }

  function step() {
    round++;
    // Use the same seeded sample for both configs, and keep the sample
    // stable across rounds so changes in attacker behavior show through.
    const cohort = createCohort(rng.child('cohort'), attackers, features, simOpts);
    const baseline = evaluate(cohort, config);
    const { candidate, detail } = mutate(config, rng);
    const trial = evaluate(cohort, candidate);
    const underCap = trial.metrics.falsePosPct <= simOpts.falseAlarmTarget + 1e-9;
    const improved = trial.objective < baseline.objective && underCap;
    const move = (last?.attackers || []).map((a) => a.adapted && attackerMove[a.type]).find(Boolean)
      || attackerMove[cohort.attackers[0]?.type] || 'bots probed the rules';
    const bCatch = Math.round(baseline.metrics.caughtPct);
    const tCatch = Math.round(trial.metrics.caughtPct);
    let change = unchanged + ' — ' + move + ', caught stayed ' + bCatch + '%';
    if (improved) {
      config = candidate;
      change = 'Round ' + round + ': ' + move + ' → ' + detail + ', caught ' + bCatch + '%→' + tCatch + '%';
    }
    store(improved ? trial : baseline, change, true);
    if (improved && autoTune) applyConfig?.(structuredClone(config));
    publish('lab_round', null, structuredClone(last));
    return structuredClone(last);
  }

  initialize(seed);
  return {
    start() { wantedRunning = true; arm(); },
    stop() { wantedRunning = false; arm(); },
    setOpts(patch = {}) {
      if (Number.isFinite(patch.roundsPerSec)) {
        roundsPerSec = Math.max(0.25, Math.min(5, patch.roundsPerSec));
      }
      if (Number.isFinite(patch.aggressiveness)) {
        simOpts.aggressiveness = Math.max(0, Math.min(1, patch.aggressiveness));
      }
      if (Number.isFinite(patch.bots)) {
        simOpts.bots = Math.max(1, Math.min(40, Math.round(patch.bots)));
      }
      if (Number.isFinite(patch.falseAlarmTarget)) {
        simOpts.falseAlarmTarget = Math.max(0, Math.min(100, patch.falseAlarmTarget));
      }
      if (patch.weights && typeof patch.weights === 'object') {
        for (const key of Object.keys(weightIds)) {
          if (Number.isFinite(patch.weights[key])) {
            config.weights[key] = Math.max(0, Math.min(1, patch.weights[key]));
          }
        }
      }
      if (Number.isFinite(patch.sensitivity)) {
        config.sensitivity = Math.max(0, Math.min(1, patch.sensitivity));
      }
      arm();
      return structuredClone({ ok: true, opts: { roundsPerSec, ...simOpts }, weights: config.weights, sensitivity: config.sensitivity });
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
