// Dealer columns run from 2 through 10, then ace.
// D doubles or hits, S doubles or stands, P splits.
const hard = {
  9: 'HDDDDHHHHH',
  10: 'DDDDDDDDHH',
  11: 'DDDDDDDDDH',
  12: 'HHSSSHHHHH',
  13: 'SSSSSHHHHH',
  14: 'SSSSSHHHHH',
  15: 'SSSSSHHHHH',
  16: 'SSSSSHHHHH',
};

const soft = {
  13: 'HHHDDHHHHH',
  14: 'HHHDDHHHHH',
  15: 'HHDDDHHHHH',
  16: 'HHDDDHHHHH',
  17: 'HDDDDHHHHH',
  18: 'SSSSSSSHHH', // Double against 3–6 when available (see below).
};

const pairs = {
  2: 'PPPPPPHHHH',
  3: 'PPPPPPHHHH',
  4: 'HHHPPHHHHH',
  6: 'PPPPPHHHHH',
  7: 'PPPPPPHHHH',
  8: 'PPPPPPPPPP',
  9: 'PPPPPSPPSS',
  11: 'PPPPPPPPPP',
};

export function rankValue(card) {
  const rank = card?.rank;
  if (rank === 'A') return 11;
  if (['J', 'Q', 'K'].includes(rank)) return 10;
  if (typeof rank === 'string' && /^(?:[2-9]|10)$/.test(rank)) return Number(rank);
  return null;
}

function basicAction(turn, dealer) {
  const { total, soft: isSoft, pair, canSplit, canDouble } = turn;
  const column = dealer - 2;
  const pairValue = isSoft ? 11 : total / 2;
  if (pair && canSplit && pairs[pairValue]?.[column] === 'P') return 'split';

  if (isSoft && total === 18 && dealer >= 3 && dealer <= 6 && canDouble) return 'double';
  const move = isSoft
    ? soft[total]?.[column] ?? (total >= 19 ? 'S' : 'H')
    : hard[total]?.[column] ?? (total >= 17 ? 'S' : 'H');
  if (move === 'D') return canDouble ? 'double' : 'hit';
  return move === 'S' ? 'stand' : 'hit';
}

const indices = [
  [16, 10, 'stand', 0],
  [15, 10, 'stand', 4],
  [20, 5, 'split', 5],
  [20, 6, 'split', 4],
  [10, 10, 'double', 4],
  [12, 3, 'stand', 2],
  [12, 2, 'stand', 3],
  [11, 11, 'double', 1],
  [9, 2, 'double', 1],
  [10, 11, 'double', 4],
  [9, 7, 'double', 3],
  [16, 9, 'stand', 5],
  [13, 2, 'hit', -1],
  [12, 4, 'hit', 0],
  [12, 5, 'hit', -2],
  [12, 6, 'hit', -1],
  [13, 3, 'hit', -2],
];

export function decideAction(turn, trueCount) {
  const dealer = rankValue(turn.dealerUp);
  const basic = basicAction(turn, dealer);
  // Preserve pair strategy (in particular splitting eights) over hard-total indices.
  if (!turn.soft) {
    for (const [total, up, action, threshold] of indices) {
      if (turn.total !== total || dealer !== up) continue;
      if (action === 'split' && !(turn.pair && turn.canSplit)) continue;
      if (action === 'double' && !turn.canDouble) continue;
      if (basic === 'split') continue;
      const applies = action === 'hit'
        ? trueCount < threshold || (total === 13 && up === 2 && trueCount === threshold)
        : trueCount >= threshold;
      if (applies && action !== basic) {
        const upLabel = up === 11 ? 'A' : up;
        return { action, indexPlay: `${action === 'split' ? '10,10' : total}v${upLabel} ${action}` };
      }
    }
  }
  return { action: basic, indexPlay: null };
}
