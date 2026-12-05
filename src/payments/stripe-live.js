// Stripe TEST-mode client for the live casino. Sequential + throttled queue; never throws; never logs secrets.
const API = 'https://api.stripe.com/v1';
const GAP_MS = Number(process.env.STRIPE_GAP_MS ?? 350);
let accountId = null, flagList = null, last = '', queued = 0, chain = Promise.resolve(), lastAt = 0;
const customers = new Map(); // playerId -> {customer, pm}

export const mode = () => ((process.env.STRIPE_SECRET_KEY || '').startsWith('sk_test_') ? 'test' : 'off');
export const backlog = () => queued;
export const info = () => ({ mode: mode(), account: accountId, radarList: flagList, lastError: last || undefined });
const dash = (path) => `https://dashboard.stripe.com/${accountId ? accountId + '/' : ''}test/${path}`;

function enqueue(fn) {
  queued++;
  const run = chain.then(async () => {
    const wait = lastAt + GAP_MS - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try { return await fn(); } finally { lastAt = Date.now(); queued--; }
  });
  chain = run.catch(() => {});
  return run;
}
async function call(method, path, params = {}, key) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API + path, { method,
      headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded',
        ...(key && method === 'POST' ? { 'Idempotency-Key': key } : {}) },
      body: method === 'GET' ? undefined : new URLSearchParams(params).toString(), signal: AbortSignal.timeout(12000) });
    const body = await res.json().catch(() => ({}));
    if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 800 * (attempt + 1))); continue; }
    return { status: res.status, body };
  }
  return { status: 599, body: { error: { message: 'stripe unavailable' } } };
}
const flat = (o, p = '') => Object.entries(o).reduce((a, [k, v]) => (typeof v === 'object' && v !== null ? { ...a, ...flat(v, `${p}${k}[`) } : { ...a, [`${p}${k}${p ? ']' : ''}`]: String(v) }), {});

export async function init() {
  if (mode() !== 'test') return;
  try {
    const a = await call('GET', '/account'); if (a.body.id) accountId = a.body.id; else last = a.body.error?.message || 'account lookup failed';
    const l = await call('GET', '/radar/value_lists?limit=100');
    flagList = (l.body.data || []).find((v) => v.alias === 'house_edge_flagged')?.id || null;
    if (!flagList) { const c = await call('POST', '/radar/value_lists', { alias: 'house_edge_flagged', name: 'House Edge flagged', item_type: 'email' });
      flagList = c.body.id || null; if (!flagList) last = c.body.error?.message || 'value list create failed'; }
  } catch (e) { last = String(e.message); }
}

async function customerFor(a) {
  if (customers.has(a.playerId)) return customers.get(a.playerId);
  const c = await call('POST', '/customers', { name: a.name || a.playerId, ...(a.email ? { email: a.email } : {}),
    'metadata[house_edge_player]': a.playerId, 'metadata[table]': a.tableId ?? '', description: 'House Edge demo player' });
  if (!c.body.id) throw new Error(c.body.error?.message || 'customer failed');
  const pmRes = await call('POST', `/payment_methods/${a.card || 'pm_card_visa'}/attach`, { customer: c.body.id });
  if (!pmRes.body.id) throw new Error(pmRes.body.error?.message || 'attach failed');
  const rec = { customer: c.body.id, pm: pmRes.body.id }; customers.set(a.playerId, rec); return rec;
}

function result(r, extra = {}) {
  const b = r.body;
  if (r.status >= 200 && r.status < 300) {
    const s = b.status === 'requires_capture' ? 'requires_capture' : b.status === 'succeeded' ? 'succeeded' : 'error';
    return { status: s, detail: b.status, stripe: { mode: 'test', paymentIntentId: b.id, customerId: b.customer, dashboardUrl: dash(`payments/${b.id}`) }, ...extra };
  }
  const e = b.error || {}; const pi = e.payment_intent?.id;
  const blocked = /fraud|highest_risk|blocked/i.test((e.decline_code || '') + (e.message || ''));
  return { status: blocked ? 'blocked' : 'declined', detail: e.decline_code || e.code || `http_${r.status}`,
    stripe: pi ? { mode: 'test', paymentIntentId: pi, customerId: null, dashboardUrl: dash(`payments/${pi}`) } : null };
}

export function deposit(a) {
  return enqueue(async () => {
    try {
      const cu = await customerFor(a);
      const r = await call('POST', '/payment_intents', { amount: String(Math.round(a.amountEur * 100)), currency: 'eur', customer: cu.customer,
        payment_method: cu.pm, confirm: 'true', 'automatic_payment_methods[enabled]': 'true', 'automatic_payment_methods[allow_redirects]': 'never',
        description: `House Edge deposit: ${a.name} → table ${a.tableId}`, ...(a.email ? { receipt_email: a.email } : {}), ...flat({ metadata: { ...a.metadata, kind: 'deposit' } }) }, a.key);
      return result(r);
    } catch (e) { last = String(e.message); return { status: 'error', detail: last, stripe: null }; }
  });
}

export function cashout(a) {
  return enqueue(async () => {
    try {
      const cu = await customerFor(a);
      const r = await call('POST', '/payment_intents', { amount: String(Math.round(a.amountEur * 100)), currency: 'eur', customer: cu.customer,
        payment_method: cu.pm, confirm: 'true', capture_method: 'manual', 'automatic_payment_methods[enabled]': 'true',
        'automatic_payment_methods[allow_redirects]': 'never', description: a.description, ...flat({ metadata: a.metadata }) }, a.key);
      const out = result(r);
      if (out.status !== 'requires_capture') return out;
      if (a.hold) return { ...out, status: 'held', detail: `uncaptured: ${a.description}` };
      const c = await call('POST', `/payment_intents/${out.stripe.paymentIntentId}/capture`, {}, `${a.key}-cap`);
      return c.status < 300 ? { ...out, status: 'succeeded', detail: 'authorised then captured' } : { ...out, status: 'error', detail: 'capture failed' };
    } catch (e) { last = String(e.message); return { status: 'error', detail: last, stripe: null }; }
  });
}

// capture or cancel a previously held cash-out (hook for the later "release" button)
export const resolveHold = (pi, release) => enqueue(() => call('POST', `/payment_intents/${pi}/${release ? 'capture' : 'cancel'}`, {}));

export function flagEmail({ email, reason }) {
  if (mode() !== 'test' || !flagList || !email) return Promise.resolve(null);
  return enqueue(async () => {
    const r = await call('POST', '/radar/value_list_items', { value_list: flagList, value: email });
    return r.body.id ? { id: r.body.id, reason, listUrl: dash(`radar/lists/${flagList}`) } : null;
  });
}
