import { adapt, DEFAULT_RULES, initialAttackerParams } from '../engine/index.js';
import { population, random, toCents, toEur } from '../engine/population.js';
import { evaluate, prepare } from '../engine/rules.js';

const labels = {
  bonus_abuser: 'Bonus abuse',
  card_tester: 'Card testing',
  bot: 'Betting bot',
  chip_dumper: 'Chip dumping',
  launderer: 'Money laundering',
};
const fixes = [
  { id: 'card-sharing', title: 'Limit accounts per card', rulePatch: { maxAccountsPerCard: 2 },
    detail: 'Stop repeated bonus claims across accounts that share a card.' },
  { id: 'graph', title: 'Enable transaction graph checks', rulePatch: { graphCheck: true },
    detail: 'Check concentrated chip transfers and lightly wagered cash-outs to a different bank.' },
  { id: 'cashout-holds', title: 'Adjust new-account cash-out holds', rulePatch: { cashoutHoldOverEur: 5800 },
    detail: 'Raise the hold threshold for new accounts to release routine high-value cash-outs.' },
  { id: 'affordability', title: 'Check affordability on smaller deposits', rulePatch: { affordabilityCheckOverEur: 2000 },
    detail: 'Check deposits above €2,000 against the sandbox bank profile, including split deposits.' },
  { id: 'behavioural-bot', title: 'Behavioural bot detection (timing, strategy accuracy, bet-vs-count)',
    rulePatch: { behaviouralBotCheck: true },
    detail: 'Require two signals: unusually regular decisions, near-perfect strategy, or bets that closely track the count.' },
  { id: 'card-testing', title: 'Card-testing velocity limit', rulePatch: { cardTestingVelocityLimit: 5 },
    detail: 'Flag more than five deposit attempts in the session when at least one third are declined.' },
];
const monthlyAttempts = 36;
const monthlyCostEur = 2000;
const gradeLimits = [2_000, 10_000, 25_000, 75_000, 150_000];
const thresholds = Array.from({ length: 10 }, (_, i) => (i + 1) / 10);
const types = Object.keys(labels);
const batchSize = types.length * 3;
const assumptions = {
  volume: 'Illustrative mid-size casino with 36 material fraud attempts per month, equally split across five attack types.',
  sample: 'Each simulated hand represents one fraud attempt with four honest control sessions. High-value players make up about 3% of the controls.',
  model: 'Monthly exposure projects mean unblocked loss per attempt. Attacker rows split that monthly figure by each attacker’s share of sample losses. Policy comparisons share one seeded population with baseline adaptation, including slower card probes and split deposits.',
  behaviour: 'Bot timing, strategy accuracy and bet-to-count correlation are synthetic session signals. Some bots exhibit regular player behaviour. Friction includes holds and blocks on honest sessions.',
  grade: 'A under €2,000, B under €10,000, C under €25,000, D under €75,000, E under €150,000, F otherwise.',
  roi: 'Monthly ROI equals exposure savings minus €2,000 in monthly control costs, divided by €2,000.',
};

function failsBehaviourCheck(actor, rand) {
  // Seed the session observations separately so enabling a rule never changes the sample.
  const distinctive = rand() < (actor.kind === 'bot' ? 0.88 : 0.002);
  const timingSpread = distinctive ? rand() * 0.16 : 0.15 + rand() * 0.75;
  const strategyAccuracy = distinctive ? 0.96 + rand() * 0.04 : 0.78 + rand() * 0.2;
  const betCountCorrelation = distinctive ? 0.55 + rand() * 0.45 : rand() * 0.7;
  return Number(timingSpread < 0.12) + Number(strategyAccuracy >= 0.97) + Number(betCountCorrelation >= 0.65) >= 2;
}

async function score(actors, rules) {
  const profiles = new Map(actors.flatMap(({ accounts }) => accounts.map((account) => [account.accountId, account])));
  return Promise.all(actors.map(async (actor) => {
    const flaggedBy = await evaluate(actor, rules, (id) => profiles.get(id));
    if (rules.behaviouralBotCheck && actor.behaviouralMatch) flaggedBy.push('behaviour');
    if (actor.depositCount > (rules.cardTestingVelocityLimit ?? Infinity) && actor.declinedRatio >= 1 / 3) {
      flaggedBy.push('card_testing');
    }
    return { ...actor, flaggedBy, blocked: flaggedBy.length > 0 };
  }));
}

function sample(actors, count, generation, offset) {
  const fraud = types.map((type) => actors.filter((actor) => actor.kind === type));
  const attempts = Array.from({ length: count }, (_, i) => fraud[(i + offset) % types.length][Math.floor(i / types.length)]);
  const honest = actors.filter((actor) => actor.kind === 'honest');
  const whales = actors.filter((actor) => actor.kind === 'whale');
  const whaleCount = Math.round(count * 4 * 0.03);
  const whaleControls = Array.from({ length: whaleCount }, (_, i) => whales[(generation * 2 + i) % whales.length]);
  const regularControls = Array.from({ length: count * 4 - whaleCount }, (_, i) =>
    honest[(generation * 7 + i) % honest.length]);
  return [...attempts, ...regularControls, ...whaleControls];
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
      const loss = actor.loss;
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

async function buildCohort({ hands, seed }) {
  const cohort = [];
  let attackerParams = initialAttackerParams();
  for (let offset = 0, generation = 0; offset < hands; offset += batchSize, generation++) {
    const laundering = attackerParams.launderer;
    // Some cohorts split deposits without increasing their wagering enough to hide the flow.
    const params = laundering.wagerMultiple !== null && generation % 3 !== 0
      ? { ...attackerParams, launderer: { ...laundering, wagerMultiple: 1.25 } }
      : attackerParams;
    const actors = population(seed, generation, params);
    prepare(actors);
    const rand = random((Math.imul(seed, 8191) ^ Math.imul(generation + 1, 65537)) >>> 0);
    for (const actor of actors) actor.behaviouralMatch = failsBehaviourCheck(actor, rand);
    cohort.push(...sample(actors, Math.min(batchSize, hands - offset), generation, (seed >>> 0) % types.length));
    const baseline = await score(actors, DEFAULT_RULES);
    attackerParams = adapt(attackerParams, { actors: baseline, generation }, DEFAULT_RULES).attackerParams;
    // In the scale scenario, slower probes still leave a rolling session footprint.
    if (attackerParams.card_tester.depositCount === 3) {
      attackerParams.card_tester = { depositCount: 7, declinedRatio: 3 / 7 };
    }
  }
  return cohort;
}

async function evaluateRun(rules, cohort) {
  const actors = await score(cohort, rules);
  const summary = metrics(actors);
  const gradeIndex = gradeLimits.findIndex((limit) => summary.exposureEurMonth < limit);
  const curve = thresholds.map((threshold) => {
    const { exposureEurMonth, fraudBlockedPct, frictionPct } = metrics(actors, threshold);
    return { threshold, fraudBlockedPct, frictionPct, exposureEurMonth };
  });
  const suggestions = [];
  for (const fix of fixes) {
    const trialRules = { ...rules, ...fix.rulePatch };
    const projected = metrics(await score(cohort, trialRules));
    const savings = toCents(summary.exposureEurMonth) - toCents(projected.exposureEurMonth);
    if (savings < 0 || (savings === 0 && projected.frictionPct >= summary.frictionPct)) continue;
    if (projected.frictionPct >= 3 && projected.frictionPct > summary.frictionPct) continue;
    suggestions.push({ ...fix, savesEurMonth: toEur(savings) });
  }
  suggestions.sort((a, b) => b.savesEurMonth - a.savesEurMonth);
  return { rules, ...summary, grade: 'ABCDEF'[gradeIndex === -1 ? 5 : gradeIndex],
    curve, suggestions, assumptions };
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
    const cohort = await buildCohort({ hands, seed });
    const baseline = await evaluateRun({ ...DEFAULT_RULES }, cohort);
    const starting = Object.keys(rules).length ? await evaluateRun({ ...DEFAULT_RULES, ...rules }, cohort) : baseline;
    latest = { baseline, starting, cohort, report: starting };
    return starting;
  }
  return {
    run: (input) => serialize(() => run(input)),
    apply: (suggestionId) => serialize(async () => {
      if (!latest) return null;
      const { baseline: before, starting, cohort } = latest;
      const chosen = suggestionId === 'all' ? starting.suggestions : starting.suggestions.filter(({ id }) => id === suggestionId);
      if (!chosen.length && suggestionId !== 'all') return null;
      const rules = Object.assign({}, starting.rules, ...chosen.map(({ rulePatch }) => rulePatch));
      const after = chosen.length ? await evaluateRun(rules, cohort) : starting;
      latest.report = after;
      const savings = toCents(before.exposureEurMonth) - toCents(after.exposureEurMonth);
      const cost = toCents(monthlyCostEur);
      return { before, after, roiPct: Math.round((savings - cost) * 1000 / cost) / 10, monthlyCostEur };
    }),
    report: () => serialize(() => latest?.report ?? run()),
  };
}
