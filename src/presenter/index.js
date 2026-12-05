const steps = [
  { step: 'floor_calm', act: 'floor' },
  { step: 'marco_flagged', act: 'floor' },
  { step: 'table', act: 'table' },
  { step: 'journey_deposit', act: 'journey' },
  { step: 'journey_signals', act: 'journey' },
  { step: 'journey_hold', act: 'journey' },
  { step: 'stripe_hold', act: 'journey' },
  { step: 'obp_trail', act: 'journey' },
  { step: 'scale', act: 'scale' },
  { step: 'scale_fixed', act: 'scale' },
];

const signalsIndex = steps.findIndex(({ step }) => step === 'journey_signals');

export function createPresenter(casino, journey) {
  let index = 0;
  let sub = 0;
  let playerOverride = null;

  function position() {
    const { player, steps: journeySteps } = journey.get(playerOverride ?? undefined);
    const playerId = playerOverride ?? player?.playerId ?? 'p_marco_92';
    const lastSignal = Math.max(0, journeySteps.filter(({ kind }) => kind === 'signal').length - 1);
    return { playerId, lastSignal };
  }

  function state({ playerId, lastSignal } = position()) {
    return { index, ...steps[index], sub: Math.min(sub, lastSignal), playerId, total: steps.length };
  }

  function broadcast(current) {
    casino.publish('presenter', null, current);
    return current;
  }

  function move(direction) {
    const currentPosition = position();
    const previous = state(currentPosition);
    const { lastSignal } = currentPosition;
    sub = previous.sub;
    if (index === signalsIndex && sub + direction >= 0 && sub + direction <= lastSignal) {
      sub += direction;
    } else {
      index = Math.max(0, Math.min(steps.length - 1, index + direction));
      sub = index === signalsIndex && direction === -1 ? lastSignal : 0;
    }
    const current = state(currentPosition);
    return current.index === previous.index && current.sub === previous.sub ? current : broadcast(current);
  }

  return {
    state,
    next: () => move(1),
    prev: () => move(-1),
    jump(input) {
      const { playerId = null } = input;
      let target = input.index;
      if (!Object.hasOwn(input, 'index')) {
        const key = Object.hasOwn(input, 'step') ? 'step' : 'act';
        target = steps.findIndex((entry) => entry[key] === input[key]);
      }
      if (!Number.isInteger(target) || target < 0 || target >= steps.length ||
        (playerId !== null && (typeof playerId !== 'string' || !playerId.trim()))) return null;
      index = target;
      sub = 0;
      playerOverride = playerId;
      return broadcast(state());
    },
    reset() {
      index = 0;
      sub = 0;
      playerOverride = null;
      return broadcast(state());
    },
  };
}
