const euros = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2, minimumFractionDigits: 0 });

function evidence({ stripe, obp }) {
  return {
    stripe: stripe ? { paymentIntentId: stripe.paymentIntentId ?? null, dashboardUrl: stripe.dashboardUrl ?? null } : null,
    obp: obp ? {
      backend: obp.backend,
      bankId: obp.bankId,
      counterpartyBankId: obp.counterpartyBankId ?? null,
      transactionIds: obp.transactionIds ?? (obp.transactionId ? [obp.transactionId] : []),
    } : null,
  };
}

export function createJourney(casino, detector) {
  const players = new Map();

  function join({ playerId, name, tableId, seat, joinedT }) {
    if (!players.has(playerId)) {
      players.set(playerId, { player: { playerId, name, tableId, seat, joinedT }, hands: 0, signals: new Set(), steps: [] });
    }
  }

  function signals(report, t, seq) {
    const record = players.get(report.playerId);
    if (!record) return;
    record.hands = report.hands;
    for (const { id, label, detail, strength } of report.reasons) {
      if (strength <= 0.5 || record.signals.has(id)) continue;
      record.signals.add(id);
      record.steps.push({ seq, step: { t, hand: report.hands, kind: 'signal', id, title: label, detail, strength } });
    }
  }

  casino.on('event', ({ type, tableId, data, t, seq }) => {
    if (type === 'reset') players.clear();
    if (type === 'snapshot') {
      for (const player of data.players) join(player);
    }
    if (type === 'player_join') join({ ...data, tableId, joinedT: t });
    if (type === 'settle') {
      // The detector may update reasons without broadcasting a score change.
      const { players: reports } = detector.snapshot();
      for (const report of Object.values(reports)) {
        if (report.tableId === tableId) signals(report, t, seq);
      }
    }

    const record = players.get(data.playerId);
    if (!record) return;
    const add = (step) => record.steps.push({ seq, step: { t, hand: data.hands ?? record.hands, ...step } });
    switch (type) {
      case 'suspicion':
        signals(data, t, seq);
        break;
      case 'alert':
        add({ kind: 'level', level: data.to, score: data.score, title: 'Moved to ' + data.to.toUpperCase() });
        break;
      case 'payment': {
        if (data.status === 'held') break;
        const { kind, amountEur, status, detail, method } = data;
        const label = kind === 'deposit' ? 'Deposit' : 'Cash-out';
        add({ kind, title: label + ' ' + euros.format(amountEur) + ' by ' + method,
          detail, amountEur, status, ...evidence(data) });
        break;
      }
      case 'hold':
        add({ kind: 'hold', title: 'Cash-out ' + euros.format(data.amountEur) + ' held',
          detail: [data.reason, data.payment?.detail].filter(Boolean).join('. '),
          amountEur: data.amountEur, risk: data.risk, ...evidence(data.payment ?? {}) });
        break;
    }
  });

  return {
    get(playerId) {
      const suspicion = detector.snapshot().players;
      if (playerId === undefined) {
        const highest = [...players.keys()].filter((id) => Object.hasOwn(suspicion, id))
          .reduce((best, id) => best === undefined || suspicion[id].score > suspicion[best].score ? id : best, undefined);
        playerId = highest ?? [...players.values()].find(({ player }) => player.name === 'marco_92')?.player.playerId;
      }
      const record = players.get(playerId);
      if (!record) return { player: null, score: 0, level: 'calm', hands: 0, steps: [] };
      const { score = 0, level = 'calm', hands = record.hands } = suspicion[playerId] ?? {};
      return {
        player: record.player, score, level, hands,
        steps: record.steps.slice().sort((a, b) => a.step.t - b.step.t || a.seq - b.seq).map(({ step }) => step),
      };
    },
  };
}
