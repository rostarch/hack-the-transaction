import { adapt, DEFAULT_RULES, initialAttackerParams, runRound } from '../engine/index.js';
import { toCents, toEur } from '../engine/population.js';

const labels = {
  bonus_abuser: 'Bonus abuse',
  card_tester: 'Card testing',
  bot: 'Betting bot',
  chip_dumper: 'Chip dumping',
  launderer: 'Money laundering',
};
const ruleTitles = {
  maxAccountsPerCard: 'Limit accounts per card',
  graphCheck: 'Enable transaction graph checks',
  maxBetsPerMinute: 'Lower the betting velocity limit',
  cashoutHoldOverEur: 'Adjust new-account cash-out holds',
  affordabilityCheckOverEur: 'Check affordability on smaller deposits',
};
const monthlyAttempts = 300;
const monthlyCostEur = 2000;
const gradeLimits = [2_000, 10_000, 25_000, 75_000, 150_000];
const thresholds = Array.from({ length: 10 }, (_, i) => (i + 1) / 10);
const types = Object.keys(labels);
const batchSize = types.length * 3;
const assumptions = {
  volume: 'Mid-size casino with 300 suspicious attempts per month (10 per day) and the simulated attacker mix.',
  sample: 'Each simulated hand is one arena fraud attempt, with four honest control sessions per attempt.',
  model: 'Exposure scales mean unblocked loss per attempt to monthly volume. Friction counts blocked honest sessions. Rule comparisons replay the same population, including simulated adaptation.',
  grade: 'A under €2,000, B under €10,000, C under €25,000, D under €75,000, E under €150,000, F otherwise.',
};

function sandboxBank() {
  const profiles = new Map();
  return {
    createAccount(account) { profiles.set(account.accountId, { ...account, backend: 'local' }); },
    getAffordability(accountId) { return profiles.get(accountId); },
  };
}

function sample(actors, count, offset) {
  const fraud = types.map((type) => actors.filter((actor) => actor.kind === type));
  const attempts = Array.from({ length: count }, (_, i) => fraud[(i + offset) % types.length][Math.floor(i / types.length)]);
  const honest = actors.filter((actor) => actor.kind === 'honest');
  const whales = actors.filter((actor) => actor.kind === 'whale');
  const whaleCount = Math.round(count * 4 * whales.length / (honest.length + whales.length));
  return [...attempts, ...honest.slice(0, count * 4 - whaleCount), ...whales.slice(0, whaleCount)];
}

function metrics(actors, threshold) {
  const byType = new Map(types.map((type) => [type, { type, label: labels[type], attempts: 0, caught: 0, leakedCents: 0 }]));
  let attempts = 0;
  let caught = 0;
  let honest = 0;
  let honestBlocked = 0;
  let leakedCents = 0;
  for (const actor of actors) {
    const blocked = threshold === undefined ? actor.blocked
      : actor.anomalyScore >= threshold || actor.flaggedBy.some((flag) => flag !== 'anomaly');
    if (!actor.isFraud) {
      honest++;
      honestBlocked += Number(blocked);
      continue;
    }
    const group = byType.get(actor.kind);
    attempts++;
    group.attempts++;
    if (blocked) {
      caught++;
      group.caught++;
    } else {
      const loss = toCents(actor.lossEur);
      leakedCents += loss;
      group.leakedCents += loss;
    }
  }
  return {
    exposureEurMonth: toEur(Math.round(leakedCents * monthlyAttempts / attempts)),
    fraudBlockedPct: Math.round(caught * 1000 / attempts) / 10,
    frictionPct: Math.round(honestBlocked * 1000 / honest) / 10,
    byAttacker: [...byType.values()].map(({ leakedCents, ...group }) => ({ ...group, leakedEur: toEur(leakedCents) })),
  };
}

async function simulate(rules, { hands, seed }, replay) {
  const actors = [];
  const cohorts = [];
  let attackerParams = initialAttackerParams();
  let proposals;
  for (let offset = 0, generation = 0; offset < hands; offset += batchSize, generation++) {
    attackerParams = replay?.[generation] ?? attackerParams;
    cohorts.push(attackerParams);
    const { result } = await runRound({ round: seed, generation, rules, attackerParams, obp: sandboxBank() });
    actors.push(...sample(result.actors, Math.min(batchSize, hands - offset), (seed >>> 0) % types.length));
    proposals ??= result.suggestions;
    if (!replay) attackerParams = adapt(attackerParams, result, rules).attackerParams;
  }
  return { actors, cohorts, proposals };
}

async function evaluateRun(rules, input, replay) {
  const { actors, cohorts, proposals } = await simulate(rules, input, replay);
  const summary = metrics(actors);
  const gradeIndex = gradeLimits.findIndex((limit) => summary.exposureEurMonth < limit);
  const curve = thresholds.map((threshold) => {
    const { exposureEurMonth, fraudBlockedPct, frictionPct } = metrics(actors, threshold);
    return { threshold, fraudBlockedPct, frictionPct, exposureEurMonth };
  });
  const suggestions = [];
  for (const { id, ruleKey, to, reason } of proposals) {
    const rulePatch = { [ruleKey]: to };
    const trial = await simulate({ ...rules, ...rulePatch }, input, cohorts);
    const projected = metrics(trial.actors);
    const savings = toCents(summary.exposureEurMonth) - toCents(projected.exposureEurMonth);
    if (savings < 0 || projected.frictionPct > summary.frictionPct ||
      (savings === 0 && projected.frictionPct === summary.frictionPct)) continue;
    suggestions.push({ id, title: ruleTitles[ruleKey], detail: reason, rulePatch, savesEurMonth: toEur(savings) });
  }
  suggestions.sort((a, b) => b.savesEurMonth - a.savesEurMonth);
  return { cohorts, report: { rules, ...summary, grade: 'ABCDEF'[gradeIndex === -1 ? 5 : gradeIndex],
    curve, suggestions, assumptions } };
}

export function createScale() {
  let latest;
  let queue = Promise.resolve();
  function serialize(operation) {
    const pending = queue.then(operation);
    queue = pending.catch(() => {});
    return pending;
  }
  async function run({ hands = 300, seed = 7, rules = {} } = {}) {
    const input = { hands, seed };
    const result = await evaluateRun({ ...DEFAULT_RULES, ...rules }, input);
    latest = { ...result, input };
    return result.report;
  }
  return {
    run: (input) => serialize(() => run(input)),
    apply: (suggestionId) => serialize(async () => {
      if (!latest) return null;
      const { report: before, input, cohorts } = latest;
      const chosen = suggestionId === 'all' ? before.suggestions : before.suggestions.filter(({ id }) => id === suggestionId);
      if (!chosen.length && suggestionId !== 'all') return null;
      const rules = Object.assign({}, before.rules, ...chosen.map(({ rulePatch }) => rulePatch));
      const result = chosen.length ? await evaluateRun(rules, input, cohorts) : latest;
      latest = { ...result, input };
      const after = result.report;
      const savings = toCents(before.exposureEurMonth) - toCents(after.exposureEurMonth);
      const cost = toCents(monthlyCostEur);
      return { before, after, roiPct: Math.round((savings - cost) * 1000 / cost) / 10, monthlyCostEur };
    }),
    report: () => serialize(() => latest?.report ?? run()),
  };
}
