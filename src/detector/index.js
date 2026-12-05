import { cardValue } from '../casino/hand.js';
import { basicAction } from '../casino/strategy.js';

const levels = ['calm', 'watch', 'review', 'hold'];
const credited = new Set(['succeeded', 'simulated', 'requires_capture']);
const fastCashoutMs = 60_000;
const largeWinCents = 50_000;
const playWeight = (samples) => samples / (samples + 12);
const clamp = (value) => Math.min(1, Math.max(0, value));
const percent = (value) => Math.round(value * 100) + '%';
const trueCount = (table) => table.remaining > 0 ? table.count * 52 / table.remaining : 0;
const defaultConfig = {
  weights: { bet_count: 0.55, accuracy: 0.62, timing: 0.76, fast_cashout: 0.2, payout_bank: 0.35 },
  thresholds: { watch: 40, review: 70, hold: 85 },
  sensitivity: 0.5,
};

export class DetectorConfigError extends Error {}

function patchNumbers(current, patch, max) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new DetectorConfigError('Expected a config object');
  }
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.hasOwn(current, key) || !Number.isFinite(value) || value < 0 || value > max) {
      throw new DetectorConfigError('Invalid detector setting: ' + key);
    }
  }
  return { ...current, ...patch };
}

function patchConfig(current, patch) {
  const { weights = {}, thresholds = {}, ...scalar } = patch;
  const { sensitivity } = patchNumbers({ sensitivity: current.sensitivity }, scalar, 1);
  const nextThresholds = patchNumbers(current.thresholds, thresholds, 100);
  const { watch, review, hold } = nextThresholds;
  if (!(0 < watch && watch < review && review < hold)) {
    throw new DetectorConfigError('Thresholds must satisfy 0 < watch < review < hold');
  }
  return { weights: patchNumbers(current.weights, weights, 1), thresholds: nextThresholds, sensitivity };
}

function append(items, item, limit) {
  items.push(item);
  if (items.length > limit) items.shift();
}

function countCard(table, card) {
  if (!card) return;
  const value = cardValue(card);
  table.count += value <= 6 ? 1 : value >= 10 ? -1 : 0;
}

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

function accuracy(player) {
  return player.decisions.filter(Boolean).length / player.decisions.length;
}

function correctAction(data, turn, table) {
  const cards = table.cards.get(data.playerId)?.[data.handIndex];
  if (!cards?.length || !data.dealerUp) return null;
  const basic = basicAction(cards, data.dealerUp, turn);
  if (data.action === basic) return true;
  if (data.soft || basic === 'split') return false;
  const up = cardValue(data.dealerUp);
  const count = trueCount(table);
  // Hard-total count indices, with the table's legal actions taking precedence.
  const key = data.total + '/' + up;
  if (data.action === 'stand') {
    const threshold = standIndices.get(key);
    return threshold !== undefined && count >= threshold;
  }
  if (data.action === 'hit') return count < (hitIndices.get(key) ?? -Infinity) || (key === '13/2' && count === -1);
  if (data.action === 'double' && turn?.canDouble) return count >= (doubleIndices.get(key) ?? Infinity);
  return data.action === 'split' && turn?.canSplit && data.total === 20 &&
    (up === 5 && count >= 5 || up === 6 && count >= 4);
}

const standIndices = new Map([['16/10', 0], ['12/3', 2], ['12/2', 3], ['15/10', 4], ['16/9', 5]]);
const hitIndices = new Map([['13/2', -1], ['12/4', 0], ['12/5', -2], ['12/6', -1], ['13/3', -2]]);
const doubleIndices = new Map([['10/10', 4], ['11/11', 1], ['9/2', 1], ['10/11', 4], ['9/7', 3]]);

export function createDetector(casino) {
  const players = new Map();
  const tables = new Map();
  const alerts = [];
  const holds = [];
  let config = structuredClone(defaultConfig);

  function join(data, tableId) {
    const { playerId, name, seat, payoutBankId } = data;
    if (players.has(playerId)) return;
    players.set(playerId, {
      playerId, name, seat, tableId, payoutBankId, active: true,
      bets: [], decisions: [], times: [], minBet: Infinity, hands: 0,
    });
  }

  function evaluate(player, sensitivity = config.sensitivity) {
    const { playerId, name, tableId, seat, hands } = player;
    const peers = [...players.values()].filter((peer) =>
      peer !== player && peer.active && peer.hands >= 15 && peer.decisions.length >= 15);
    const rates = peers.map(accuracy).sort((a, b) => a - b);
    const typical = rates.length
      ? (rates[Math.floor((rates.length - 1) / 2)] + rates[Math.floor(rates.length / 2)]) / 2
      : 0.88;
    const r = correlation(player.bets, player.minBet);
    const rate = accuracy(player);
    const spread = timingSpread(player.times);
    const reasons = [];
    let survival = 1;
    function add(id, label, detail, strength, weight = playWeight(hands)) {
      if (!(strength > 0) || !weight || !config.weights[id]) return;
      const contribution = strength * weight * config.weights[id];
      survival *= 1 - contribution;
      reasons.push({ id, label, detail, strength, contribution });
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

    // Calibrate the combined score once enough play has been observed. A steep
    // bet ramp can have a low linear correlation across several negative shoes.
    const calibration = 1 + 0.32 * clamp((hands - 20) / 40);
    const raw = 100 * (1 - survival ** calibration);
    const score = Math.min(hands < 15 ? 69 : 100, Math.round(raw * 4 ** (2 * sensitivity - 1)));
    const { watch, review, hold } = config.thresholds;
    const level = score >= hold ? 'hold' : score >= review ? 'review' : score >= watch ? 'watch' : 'calm';
    reasons.sort((a, b) => b.contribution - a.contribution);
    return { playerId, name, tableId, seat, score, level, hands,
      reasons: reasons.map(({ id, label, detail, strength }) => ({ id, label, detail, strength })) };
  }

  function review(player, force, record) {
    const assessment = evaluate(player);
    const { playerId, name, tableId, score, level, hands, reasons } = assessment;
    const previous = player.report;
    const history = record || score !== previous?.score
      ? [...(previous?.history ?? []), score].slice(-40) : previous.history;
    const report = { ...assessment, history };
    player.report = report;
    const published = player.published;
    if (force || Math.abs(score - (published?.score ?? 0)) >= 1 || level !== (published?.level ?? 'calm')) {
      player.published = report;
      casino.publish('suspicion', tableId, report);
    }
    const from = previous?.level ?? 'calm';
    if (levels.indexOf(level) > levels.indexOf(from)) {
      const alert = { playerId, name, tableId, from, to: level, score, hands,
        headline: name + ' moved to ' + level.toUpperCase() + ': ' + reasons[0].label };
      append(alerts, alert, 30);
      casino.publish('alert', tableId, alert);
    }
    return { playerId, name, score, level };
  }

  function observe({ type, tableId, data, t }) {
    if (type === 'reset') {
      players.clear();
      tables.clear();
      alerts.length = holds.length = 0;
    }
    if (type === 'snapshot') {
      for (const player of data.players) join(player, player.tableId);
    }
    if (!tableId) return;
    if (!tables.has(tableId)) tables.set(tableId, { count: 0, remaining: 311, cards: new Map() });
    const table = tables.get(tableId);
    const player = players.get(data.playerId);
    switch (type) {
      case 'player_join':
        join(data, tableId);
        break;
      case 'player_leave':
        if (player) player.active = false;
        break;
      case 'shuffle':
        table.count = 0;
        table.remaining = data.decks * 52 - 1;
        break;
      case 'round_start':
        table.roundId = data.roundId;
        table.startCount = trueCount(table);
        table.cards.clear();
        table.turn = undefined;
        break;
      case 'bet':
        if (player && data.roundId === table.roundId) {
          player.pendingBet = { amount: data.amount, count: table.startCount };
          player.minBet = Math.min(player.minBet, data.amount);
        }
        break;
      case 'card':
        table.remaining = data.shoe?.remaining ?? table.remaining;
        if (!data.faceUp || !data.card) break;
        countCard(table, data.card);
        if (data.to !== 'dealer') {
          if (!table.cards.has(data.to)) table.cards.set(data.to, []);
          const hands = table.cards.get(data.to);
          (hands[data.handIndex] ??= []).push(data.card);
        }
        break;
      case 'hole_reveal':
        countCard(table, data.card);
        break;
      case 'turn':
        table.turn = data;
        break;
      case 'decision': {
        if (!player) break;
        const turn = table.turn?.playerId === data.playerId ? table.turn : undefined;
        const correct = correctAction(data, turn, table);
        if (correct !== null) append(player.decisions, correct, 240);
        if (!data.timedOut && Number.isFinite(data.thinkMs)) append(player.times, data.thinkMs, 240);
        if (data.action === 'split') {
          const hands = table.cards.get(data.playerId);
          if (hands?.[data.handIndex]?.length === 2) {
            hands.splice(data.handIndex + 1, 0, [hands[data.handIndex].pop()]);
          }
        }
        table.turn = undefined;
        break;
      }
      case 'settle': {
        const settled = new Map();
        for (const { playerId, net } of data.results) {
          const participant = players.get(playerId);
          if (!participant) continue;
          participant.hands++;
          settled.set(playerId, (settled.get(playerId) ?? 0) + Math.round((net ?? 0) * 100));
          if (participant.pendingBet) {
            append(participant.bets, participant.pendingBet, 120);
            participant.pendingBet = undefined;
          }
        }
        for (const [id, netCents] of settled) {
          if (netCents >= largeWinCents) players.get(id).lastLargeWin = { t, netCents };
        }
        for (const participant of players.values()) {
          if (participant.tableId === tableId && participant.active) {
            review(participant, false, settled.has(participant.playerId));
          }
        }
        break;
      }
      case 'payment':
        if (!player) break;
        if (data.kind === 'deposit' && credited.has(data.status) && data.obp?.bankId) {
          player.depositBankId = data.obp.bankId;
        }
        if (data.kind === 'cashout') {
          const win = player.lastLargeWin;
          const elapsed = t - win?.t;
          if (elapsed >= 0 && elapsed <= fastCashoutMs) {
            player.fastCashout = { netCents: win.netCents, elapsed };
          }
        }
        review(player, true, true);
        break;
      case 'hold':
        holds.push(data);
        break;
    }
  }

  casino.on('event', observe);
  return {
    getConfig() {
      return structuredClone(config);
    },
    updateConfig(patch) {
      config = patchConfig(config, patch);
      const payload = {
        config: structuredClone(config),
        players: [...players.values()].map((player) => review(player, false, false)),
      };
      casino.publish('detector_config', null, payload);
      return payload.config;
    },
    levelAt(playerId, sensitivity) {
      const player = players.get(playerId);
      return player ? evaluate(player, sensitivity).level : 'calm';
    },
    snapshot() {
      return { players: Object.fromEntries([...players.values()]
        .filter((player) => player.report).map((player) => [player.playerId, player.report])),
      alerts: [...alerts], holds: [...holds] };
    },
    holdPolicy({ playerId }) {
      const report = players.get(playerId)?.report;
      if (report?.level === 'hold') return { reason: report.reasons[0].label, risk: report.score };
    },
  };
}
