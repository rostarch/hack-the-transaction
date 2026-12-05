// Payments facade (ORCH-owned). Stripe TEST mode + real OBP sandbox, with honest simulated/local fallbacks. Never throws.
import './../env.js';
import * as sx from './stripe-live.js';
import * as bank from './obp-live.js';

let seq = 0;
const runId = Date.now().toString(36);
const recent = [];
const players = new Map(); // playerId -> {email, name}
let lastSimStripe = 0;
const SIM_STRIPE_EVERY_MS = Number(process.env.SIM_STRIPE_EVERY_MS ?? 6000);

export async function init() {
  await Promise.allSettled([sx.init(), bank.init()]);
  return status();
}
export function reset() { players.clear(); }
export const flag = (a) => sx.flagEmail({ ...a, email: a.email ?? players.get(a.playerId)?.email });

const key = []; // real (non-crowd) payments are kept separately so a busy crowd never pushes them out
function push(p, sim) {
  recent.unshift(p); recent.length = Math.min(recent.length, 60);
  if (p.stripe || p.obp || (!sim && p.status === 'held')) { key.unshift(p); key.length = Math.min(key.length, 60); }
  return p;
}
function base(kind, a, method) {
  return { id: `pay_${runId}_${++seq}`, playerId: a.playerId, kind, amountEur: a.amountEur, method,
    status: 'simulated', t: Date.now(), stripe: null, obp: null, detail: 'simulated' };
}
const meta = (a) => ({ player: a.name ?? a.playerId, table: a.tableId ?? '', risk_score: String(a.risk_score ?? a.hold?.risk ?? 0),
  signals: (a.signals ?? (a.hold ? [a.hold.reason] : [])).join(',').slice(0, 480), ...(a.hold ? { house_edge_decision: 'HOLD' } : {}) });

export async function deposit(a) {
  const p = base('deposit', a, 'card');
  try {
    players.set(a.playerId, { email: a.email, name: a.name });
    const wantStripe = sx.mode() === 'test' && (!a.sim || (Date.now() - lastSimStripe > SIM_STRIPE_EVERY_MS && sx.backlog() < 3));
    if (a.sim && wantStripe) lastSimStripe = Date.now();
    if (wantStripe) {
      const r = await sx.deposit({ ...a, metadata: meta(a), key: `${runId}-dep-${p.id}` });
      if (a.sim && !['succeeded', 'requires_capture'].includes(r.status)) Object.assign(p, { stripe: r.stripe, detail: `crowd deposit (stripe ${r.detail}; simulated)` });
      else Object.assign(p, { status: r.status, stripe: r.stripe, detail: r.detail });
    } else p.detail = sx.mode() === 'test' ? 'crowd deposit (batched, not sent to Stripe)' : 'simulated (no Stripe test key)';
    if (!a.sim && ['succeeded', 'requires_capture', 'simulated'].includes(p.status)) {
      p.obp = await bank.recordDeposit({ ...a, stripePi: p.stripe?.paymentIntentId });
    }
  } catch (e) { p.status = 'error'; p.detail = String(e.message).slice(0, 120); }
  return push(p, a.sim);
}

export async function cashout(a) {
  const p = base('cashout', a, 'bank');
  try {
    const wantStripe = sx.mode() === 'test' && !a.sim;
    if (wantStripe) {
      const r = await sx.cashout({ ...a, metadata: { ...meta(a), kind: 'cashout' }, key: `${runId}-out-${p.id}`,
        description: a.hold ? `Held by House Edge: ${a.hold.reason}, risk ${a.hold.risk}` : `House Edge payout: ${a.name} €${a.amountEur}` });
      Object.assign(p, { status: r.status, stripe: r.stripe, detail: r.detail });
    }
    if (!a.sim && !a.hold && (!wantStripe || p.status === 'succeeded' || p.status === 'simulated')) {
      p.obp = await bank.recordCashout({ ...a, stripePi: p.stripe?.paymentIntentId });
    } else if (a.hold && !wantStripe) { p.status = 'held'; p.detail = 'held (simulated)'; }
  } catch (e) { p.status = 'error'; p.detail = String(e.message).slice(0, 120); }
  return push(p, a.sim);
}

export function status() { return { stripe: sx.info(), obp: bank.info(), recent, key }; }
export const obpProof = () => bank.proof();
