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

async function obpGet(e, path) {
  const res = await fetch(`${e.base}${path}`, {
    headers: { Authorization: `DirectLogin token="${token}"` }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`GET ${path} http ${res.status}`);
  return res.json();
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
    state = ok
      ? { backend: 'live', label: 'OBP sandbox: live', entitlements: ents, reason: 'roles granted' }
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
  if (!rec) return { balanceEur: 0, monthlyIncomeEur: 0, backend: state.backend };
  const balanceEur = Number(rec.account.balance.amount);
  const salaries = rec.transactions.transactions.filter((t) => t.details.description === 'SALARY')
    .map((t) => Number(t.details.value.amount));
  const monthlyIncomeEur = salaries.length ? salaries.reduce((a, b) => a + b, 0) / salaries.length : 0;
  return { balanceEur, monthlyIncomeEur: Math.round(monthlyIncomeEur * 100) / 100, backend: state.backend };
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
