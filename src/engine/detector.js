import { initialAttackerParams, population, random } from './population.js';

export function features(actor, accountsPerCard) {
  const { deposit, wager, cashout } = actor.accounts[0];
  return [
    actor.betsPerMinute, actor.winRate, actor.depositCount, actor.declinedRatio,
    deposit ? wager / deposit : 0, accountsPerCard, deposit ? cashout / deposit : 0,
  ];
}

const expectedDepth = [0, 0];
function averageDepth(size) {
  for (let n = expectedDepth.length; n <= size; n++) {
    expectedDepth[n] = expectedDepth[n - 1] + 2 / n;
  }
  return expectedDepth[size];
}

function tree(rows, depth, rand) {
  if (depth === 7 || rows.length < 2) return { size: rows.length };
  const ranges = rows[0].map((_, column) => {
    const values = rows.map((row) => row[column]);
    return { column, min: Math.min(...values), max: Math.max(...values) };
  }).filter(({ min, max }) => min < max);
  if (!ranges.length) return { size: rows.length };
  // Weight deposit activity because probing is the rarest pattern in the training mix.
  const depositRanges = ranges.filter(({ column }) => column === 2 || column === 3);
  const candidates = [...ranges, ...depositRanges, ...depositRanges, ...depositRanges];
  const { column, min, max } = candidates[Math.floor(rand() * candidates.length)];
  const split = min + (max - min) * Math.max(Number.EPSILON, rand());
  return {
    column, split,
    left: tree(rows.filter((row) => row[column] < split), depth + 1, rand),
    right: tree(rows.filter((row) => row[column] >= split), depth + 1, rand),
  };
}

function pathLength(node, row) {
  if (node.size !== undefined) return averageDepth(node.size);
  return 1 + pathLength(row[node.column] < node.split ? node.left : node.right, row);
}

function train() {
  const rand = random(14291);
  const params = initialAttackerParams();
  const examples = Array.from({ length: 10 }, (_, i) => population(i + 100, 0, params)).flat();
  // Rare card-probing examples calibrate the high end of the score.
  const cards = examples.filter((actor) => actor.kind === 'card_tester');
  const routine = examples.filter((actor) => actor.kind !== 'card_tester');
  const vector = (actor) => features(actor, actor.kind === 'bonus_abuser' ? actor.accounts.length : 1);
  const training = [...routine, cards[0]].map(vector);
  const sampleSize = 128;
  const trees = Array.from({ length: 50 }, () => {
    const sample = training.slice();
    for (let i = 0; i < sampleSize; i++) {
      const j = i + Math.floor(rand() * (sample.length - i));
      [sample[i], sample[j]] = [sample[j], sample[i]];
    }
    return tree(sample.slice(0, sampleSize), 0, rand);
  });
  const raw = (row) => 2 ** (-trees.reduce((sum, root) => sum + pathLength(root, row), 0)
    / trees.length / averageDepth(sampleSize));
  const routineHigh = Math.max(...routine.map((actor) => raw(vector(actor))));
  const cardLow = Math.min(...cards.map((actor) => raw(vector(actor))));
  const cutoff = (routineHigh + cardLow) / 2;
  return (row) => {
    const score = raw(row);
    const scaled = score <= cutoff ? 0.95 * (score - 0.3) / (cutoff - 0.3)
      : 0.95 + 0.05 * (score - cutoff) / Math.max(0.001, cardLow - cutoff);
    return Math.max(0, Math.min(1, scaled));
  };
}

let model;
export function anomalyScore(row) {
  model ??= train();
  return model(row);
}
