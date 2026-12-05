// Payments facade (ORCH-owned). STUB for C1/C2 — real Stripe/OBP wiring lands from the orchestrator.
let n = 0; const recent = [];
export async function init() {}
function mk(kind, a) {
  const p = { id: `pay_${++n}`, playerId: a.playerId, kind, amountEur: a.amountEur, method: kind === 'deposit' ? 'card' : 'bank',
    status: 'simulated', t: Date.now(), stripe: null, obp: null, detail: 'simulated (stub)' };
  recent.unshift(p); recent.length = Math.min(recent.length, 50); return p;
}
export async function deposit(a) { return mk('deposit', a); }
export async function cashout(a) { return mk('cashout', a); }
export function status() { return { stripe: { mode: 'off' }, obp: { backend: 'local' }, recent }; }
export function reset() {}
