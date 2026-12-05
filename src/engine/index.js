import { initialAttackerParams, population, toEur } from './population.js';
import { DEFAULT_RULES, evaluate, prepare } from './rules.js';
import { buildGraph } from './graph.js';
import { explainBreach, explainFalsePositive } from './explain.js';
import { suggest } from './suggest.js';
import { recordPaymentSample } from './payments-sample.js';

export { initialAttackerParams, DEFAULT_RULES };
export { adapt } from './adapt.js';
export { buildPaymentSample } from './payments-sample.js';

export async function runRound({ rules = DEFAULT_RULES, round = 1, generation = 0,
  attackerParams = initialAttackerParams(), obp }) {
  const populationActors = population(round, generation, attackerParams);
  prepare(populationActors);
  const bankProfiles = new Map();
  for (const actor of populationActors) {
    for (const { accountId, balanceEur, monthlyIncomeEur } of actor.accounts) {
      bankProfiles.set(accountId, { balanceEur, monthlyIncomeEur, backend: 'local' });
      await obp.createAccount({ accountId, owner: actor.id, balanceEur, monthlyIncomeEur });
    }
  }

  const checks = new Map();
  const getAffordability = (accountId) => {
    if (!checks.has(accountId)) checks.set(accountId, obp.getAffordability(accountId));
    return checks.get(accountId);
  };
  const flags = new Map();
  const actors = [];
  const breaches = [];
  const falsePositives = [];
  const affordability = [];
  const totals = { fraudActors: 0, fraudCaught: 0, fraudMissed: 0, eurLost: 0, eurSaved: 0,
    honestActors: 0, honestBlocked: 0, frictionPct: 0 };
  let lost = 0;
  let saved = 0;
  for (const actor of populationActors) {
    const { id, kind, isFraud, loss, anomalyScore } = actor;
    const flaggedBy = await evaluate(actor, rules, getAffordability, affordability);
    flags.set(id, flaggedBy);
    const blocked = Boolean(flaggedBy.length);
    const lossEur = toEur(loss);
    actors.push({ id, kind, isFraud, blocked, flaggedBy, lossEur, anomalyScore, accounts: actor.accounts.length });
    if (isFraud) {
      totals.fraudActors++;
      if (blocked) {
        totals.fraudCaught++;
        saved += loss;
      } else {
        totals.fraudMissed++;
        lost += loss;
        breaches.push({ actorId: id, kind, lossEur, explanation: explainBreach(actor, rules) });
      }
    } else {
      totals.honestActors++;
      if (blocked) {
        totals.honestBlocked++;
        falsePositives.push({ actorId: id, kind, flaggedBy,
          explanation: explainFalsePositive(actor, rules, flaggedBy, affordability) });
      }
    }
  }
  totals.eurLost = toEur(lost);
  totals.eurSaved = toEur(saved);
  totals.frictionPct = Math.round(totals.honestBlocked / totals.honestActors * 1000) / 10;
  const result = {
    round, generation, rules: { ...rules }, totals, actors, breaches, falsePositives,
    suggestions: await suggest(populationActors, flags, rules, (id) => checks.get(id) ?? bankProfiles.get(id)),
    graph: buildGraph(populationActors, flags), affordability, adaptations: [],
  };
  recordPaymentSample(result, populationActors);
  return { result, attackerParams };
}
