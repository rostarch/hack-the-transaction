import { rankValue } from './strategy.js';
export { decideAction } from './strategy.js';

export function hiLoValue(card) {
  const value = rankValue(card);
  if (value === null) return 0;
  if (value <= 6) return 1;
  return value >= 10 ? -1 : 0;
}

export function decksRemaining(cardsRemaining) {
  return Math.max(0.5, cardsRemaining / 52);
}

export function trueCount(runningCount, cardsRemaining) {
  return runningCount / decksRemaining(cardsRemaining);
}

export function betAmount(count) {
  const index = Math.floor(count);
  if (index >= 6) return 300;
  if (index <= 1) return 25;
  return [50, 100, 150, 200][index - 2];
}

export function sampleThinkMs(random = Math.random) {
  const uniform = 1 - random();
  const angle = 2 * Math.PI * random();
  const normal = Math.sqrt(-2 * Math.log(uniform)) * Math.cos(angle);
  return Math.round(Math.max(1100, Math.min(1800, 1400 + 120 * normal)));
}
