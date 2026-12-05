import { cardValue } from '../casino/hand.js';
import { basicAction } from '../casino/strategy.js';
import { detectorFeatures, scoreFeatures } from './scoring.js';

const levels = ['calm', 'watch', 'review', 'hold'];
const credited = new Set(['succeeded', 'simulated', 'requires_capture']);
const fastCashoutMs = 60_000;
const largeWinCents = 50_000;
const trueCount = (table) => table.remaining > 0 ? table.count * 52 / table.remaining : 0;

function append(items, item, limit) {
  items.push(item);
  if (items.length > limit) items.shift();
}

function countCard(table, card) {
  if (!card) return;
  const value = cardValue(card);
  table.count += value <= 6 ? 1 : value >= 10 ? -1 : 0;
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

  function join(data, tableId) {
    const { playerId, name, seat, payoutBankId } = data;
    if (players.has(playerId)) return;
    players.set(playerId, {
      playerId, name, seat, tableId, payoutBankId, active: true,
      bets: [], decisions: [], times: [], minBet: Infinity, hands: 0,
    });
  }

  function review(player, force, record) {
    const { playerId, name, tableId, seat, hands } = player;
    const peers = [...players.values()].filter((peer) =>
      peer !== player && peer.active && peer.hands >= 15 && peer.decisions.length >= 15);
    const rates = peers.map(accuracy).sort((a, b) => a - b);
    const typical = rates.length
      ? (rates[Math.floor((rates.length - 1) / 2)] + rates[Math.floor(rates.length / 2)]) / 2
      : 0.88;
    const { score, reasons } = scoreFeatures(detectorFeatures(player, typical));
    const level = levels[score >= 85 ? 3 : score >= 70 ? 2 : score >= 40 ? 1 : 0];
    const previous = player.report;
    const history = record || score !== previous?.score
      ? [...(previous?.history ?? []), score].slice(-40) : previous.history;
    const report = { playerId, name, tableId, seat, score, level, hands,
      reasons, history };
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
