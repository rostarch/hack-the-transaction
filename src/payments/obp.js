// OBP adapter (ORCH-owned). Two backends: real OBP (DirectLogin, needs roles) or an OBP-shaped local bank.
import fs from 'node:fs';

const LOCAL_LABEL = 'OBP-compatible bank (local)';
const BANK_ID = 'house-edge.bank';
const PUBLIC_SANDBOX = 'https://apisandbox.openbankproject.com';
let state = { backend: 'local', label: LOCAL_LABEL, entitlements: [], reason: 'not checked' };
let token = null;
const localAccounts = new Map(); // id -> OBP v5.1.0-shaped account + transactions
let banksCache = null;

function env() {
  // load /home/box/.secrets/obp.env-style file if OBP_ENV_FILE set or present; values never logged
  const file = process.env.OBP_ENV_FILE;
  if (file && fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  }
  return {
    base: (process.env.OBP_BASE_URL || '').replace(/\/$/, ''),
    user: process.env.OBP_USERNAME, pass: process.env.OBP_PASSWORD, key: process.env.OBP_CONSUMER_KEY,
  };
}

async function directLogin(e) {
  const res = await fetch(`${e.base}/my/logins/direct`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json',
      DirectLogin: `username="${e.user}", password="${e.pass}", consumer_key="${e.key}"` },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`login http ${res.status}`);
  return (await res.json()).token;
}

async function obpReq(e, method, path, body) {
  const res = await fetch(`${e.base}${path}`, { method,
    headers: { Authorization: `DirectLogin token="${token}"`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(`${method} ${path} http ${res.status}`); err.status = res.status; err.body = j; throw err; }
  return j;
}
const obpGet = (e, path) => obpReq(e, 'GET', path);

// ---- live backend: real OBP bank, accounts, historical transactions --------
const LIVE_BANK = 'house-edge-bank';
const FUNDING = 'he-funding';
const liveReady = new Map(); // accountId -> true once created + funded on real OBP
let userId = null;
async function ensureLiveAccount(e, accountId, balanceEur, monthlyIncomeEur) {
  // cache key includes the profile so a changed balance/income never reuses stale seeded data
  const ck = `${accountId}|${balanceEur}|${monthlyIncomeEur}`;
  if (liveReady.has(ck)) return;
  accountId = `${accountId}-${Math.round(balanceEur)}-${Math.round(monthlyIncomeEur)}`.replace(/[^A-Za-z0-9-]/g, '');
  const put = (id, label) => obpReq(e, 'PUT', `/obp/v5.0.0/banks/${LIVE_BANK}/accounts/${id}`, {
    user_id: userId, label, product_code: 'HE', balance: { currency: 'EUR', amount: '0' }, branch_id: 'MAIN',
    account_routings: [{ scheme: 'OBP', address: id }] }).then(() => 'created').catch((err) => { if (err.status !== 400 && err.status !== 409) throw err; return 'exists'; });
  if (!liveReady.has(FUNDING)) { await put(FUNDING, 'Employer / funding'); liveReady.set(FUNDING, true); }
  if ((await put(accountId, `player ${accountId}`)) === 'exists') { liveReady.set(ck, accountId); return; } // already seeded: never re-post history
  const tx = (amount, description, daysAgo) => {
    const d = new Date(Date.now() - daysAgo * 864e5).toISOString().replace(/\.\d+Z$/, 'Z');
    return obpReq(e, 'POST', `/obp/v4.0.0/banks/${LIVE_BANK}/management/historical/transactions`, {
      from_account_id: FUNDING, to_account_id: accountId, value: { currency: 'EUR', amount: amount.toFixed(2) },
      description, posted: d, completed: d, type: 'SANDBOX_TAN', charge_policy: 'SHARED' });
  };
  for (const m of [61, 31, 1]) await tx(monthlyIncomeEur, 'SALARY', m);
  const rest = balanceEur - 3 * monthlyIncomeEur;
  if (rest > 0) await tx(rest, 'SAVINGS', 90);
  liveReady.set(ck, accountId);
}
async function liveAffordability(e, accountId) {
  const acc = await obpGet(e, `/obp/v4.0.0/banks/${LIVE_BANK}/accounts/${accountId}/owner/account`);
  const txs = await obpGet(e, `/obp/v3.0.0/banks/${LIVE_BANK}/accounts/${accountId}/owner/transactions`);
  const sal = (txs.transactions || []).filter((t) => t.details?.description === 'SALARY').map((t) => Math.abs(Number(t.details.value.amount)));
  return { balanceEur: Number(acc.balance?.amount || 0),
    monthlyIncomeEur: sal.length ? Math.round(sal.reduce((a, b) => a + b, 0) / sal.length * 100) / 100 : 0, backend: 'live' };
}

export async function initObp() {
  const e = env();
  if (!(e.base && e.user && e.pass && e.key)) {
    state = { backend: 'local', label: LOCAL_LABEL, entitlements: [], reason: 'no OBP credentials' };
    return state;
  }
  try {
    token = await directLogin(e);
    const me = await obpGet(e, '/obp/v5.1.0/users/current');
    const ents = (me.entitlements?.list || []).map((x) => x.role_name);
    const needed = ['CanCreateBank', 'CanCreateHistoricalTransaction'];
    const ok = needed.every((r) => ents.includes(r)) || ents.includes('CanCreateEntitlementAtAnyBank');
    userId = me.user_id;
    if (ok) await obpReq(e, 'POST', '/obp/v5.0.0/banks', { id: LIVE_BANK, bank_code: 'HEDGE', full_name: 'House Edge Player Bank',
      logo: '', website: '', bank_routings: [{ scheme: 'OBP', address: LIVE_BANK }] }).catch((err) => { if (err.status >= 500) throw err; });
    const host = new URL(e.base).hostname;
    const where = /localhost|127\.0\.0\.1/.test(host) ? 'OBP-API (self-hosted): live' : 'OBP sandbox: live';
    state = ok
      ? { backend: 'live', label: where, entitlements: ents, reason: 'roles granted' }
      : { backend: 'local', label: LOCAL_LABEL, entitlements: ents, reason: 'login ok, roles pending' };
  } catch (err) {
    state = { backend: 'local', label: LOCAL_LABEL, entitlements: [], reason: String(err.message) };
  }
  return state;
}

export function obpStatus() { return { ...state }; }

// OBP v5.1.0 shapes (subset) ------------------------------------------------
function obpAccount(accountId, owner, balanceEur) {
  return { id: accountId, bank_id: BANK_ID, label: owner, number: accountId,
    owners: [{ id: owner, provider: 'house-edge', display_name: owner }],
    balance: { currency: 'EUR', amount: balanceEur.toFixed(2) }, account_routings: [] };
}
function obpTx(accountId, amountEur, desc, daysAgo) {
  return { id: `${accountId}-tx-${daysAgo}-${desc}`, this_account: { id: accountId, bank_routing: { address: BANK_ID } },
    details: { type: 'SANDBOX_TAN', description: desc, completed: new Date(Date.now() - daysAgo * 864e5).toISOString(),
      value: { currency: 'EUR', amount: amountEur.toFixed(2) } } };
}

export async function createAccount({ accountId, owner, balanceEur, monthlyIncomeEur }) {
  // Real-backend account creation is a follow-up once roles exist; the local bank always holds the record.
  const transactions = [0, 1, 2].map((m) => obpTx(accountId, monthlyIncomeEur, 'SALARY', 30 * m + 1));
  localAccounts.set(accountId, { account: obpAccount(accountId, owner, balanceEur), transactions: { transactions } });
  return localAccounts.get(accountId).account;
}

export async function getAffordability(accountId) {
  const rec = localAccounts.get(accountId);
  if (rec && state.backend === 'live') {
    try {
      const e = env();
      const bal = Number(rec.account.balance.amount);
      const inc = rec.transactions.transactions[0] ? Number(rec.transactions.transactions[0].details.value.amount) : 0;
      await ensureLiveAccount(e, accountId, bal, inc);
      const live = await liveAffordability(e, liveReady.get(`${accountId}|${bal}|${inc}`));
      if (Number.isFinite(live.balanceEur) && Number.isFinite(live.monthlyIncomeEur)) return live;
      state.lastError = 'invalid amounts from OBP; used local record';
    } catch (err) { /* fall through to local record, labelled */ state.lastError = String(err.message); }
  }
  if (!rec) return { balanceEur: 0, monthlyIncomeEur: 0, backend: 'local' };
  const balanceEur = Number(rec.account.balance.amount);
  const salaries = rec.transactions.transactions.filter((t) => t.details.description === 'SALARY')
    .map((t) => Number(t.details.value.amount));
  const monthlyIncomeEur = salaries.length ? salaries.reduce((a, b) => a + b, 0) / salaries.length : 0;
  return { balanceEur, monthlyIncomeEur: Math.round(monthlyIncomeEur * 100) / 100, backend: 'local' };
}

export async function publicBanks() {
  if (banksCache) return banksCache;
  try {
    const base = env().base || PUBLIC_SANDBOX;
    const res = await fetch(`${base}/obp/v5.1.0/banks`, { signal: AbortSignal.timeout(6000) });
    const j = await res.json();
    banksCache = (j.banks || []).map((b) => b.id).slice(0, 12);
  } catch { banksCache = []; }
  return banksCache;
}

export function _resetLocal() { localAccounts.clear(); }
