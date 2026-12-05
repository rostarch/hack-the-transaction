import { toEur } from './population.js';

export function buildGraph(actors, flags) {
  const nodes = new Map();
  const edges = [];
  const ordered = [...actors].sort((a, b) => Number(b.isFraud) - Number(a.isFraud)
    || flags.get(b.id).length - flags.get(a.id).length);
  for (const actor of ordered) {
    const flagged = Boolean(flags.get(actor.id).length);
    const actorNodes = new Map();
    const actorEdges = [];
    function add(kind, label) {
      const id = (kind === 'account' ? 'acc' : kind) + ':' + label;
      actorNodes.set(id, { id, kind, label, flagged, actorKind: actor.kind });
      return id;
    }
    function link(from, to, type, cents) {
      actorEdges.push({ from, to, type, amountEur: toEur(cents) });
    }
    for (const a of actor.accounts) {
      const account = add('account', a.accountId);
      link(add('card', a.cardFingerprint), account, 'deposit', a.deposit);
      if (a.transfer) link(account, add('account', a.partner), 'game_transfer', a.transfer);
      if (a.cashout) link(account, add('bank', a.bankAccount), 'cashout', a.cashout);
    }
    const additional = [...actorNodes.keys()].filter((id) => !nodes.has(id)).length;
    if (nodes.size + additional > 120) continue;
    for (const [id, node] of actorNodes) {
      if (!nodes.has(id) || node.flagged) nodes.set(id, node);
    }
    edges.push(...actorEdges);
  }
  return { nodes: [...nodes.values()], edges };
}
