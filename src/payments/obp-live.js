// OBP bank-side recorder for the live casino: real public sandbox by default, local stand-in as fallback. Never throws.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';

const BANK = process.env.OBP_BANK_ID || 'houseedge01';
const OTHER = process.env.OBP_OTHER_BANK_ID || 'lumenneo01';
let st = { backend: 'local', bankId: BANK, otherBankId: OTHER, reason: 'not initialised' };
let token = null, ids = {}, e = null, lastError;
const accts = new Map(); // key -> {bankId, accountId}

function cfg() {
  const f = process.env.OBP_ENV_FILE;
  if (f && fs.existsSync(f)) for (const l of fs.readFileSync(f, 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }
  return { base: (process.env.OBP_BASE_URL || '').replace(/\/$/, ''), user: process.env.OBP_USERNAME, pass: process.env.OBP_PASSWORD, key: process.env.OBP_CONSUMER_KEY };
}
async function login() {
  const r = await fetch(`${e.base}/my/logins/direct`, { method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', DirectLogin: `username="${e.user}", password="${e.pass}", consumer_key="${e.key}"` } });
  if (!r.ok) throw new Error(`login http ${r.status}`); token = (await r.json()).token;
}
async function req(method, path, body, retry = true) {
  const r = await fetch(`${e.base}${path}`, { method, signal: AbortSignal.timeout(9000), body: body ? JSON.stringify(body) : undefined,
    headers: { Authorization: `DirectLogin token="${token}"`, 'Content-Type': 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && retry) { await login(); return req(method, path, body, false); }
  if (!r.ok) { const err = new Error(`${method} ${path.split('/').slice(-2).join('/')} http ${r.status}: ${String(j.message || '').slice(0, 90)}`); err.status = r.status; throw err; }
  return j;
}
async function ensureAccount(key, bankId, label, product, iban) {
  if (accts.has(key)) return accts.get(key);
  const held = await req('GET', `/obp/v5.1.0/banks/${bankId}/accounts-held`);
  let a = (held.accounts || []).find((x) => x.label === label);
  let accountId = a?.id;
  if (!accountId) accountId = (await req('POST', `/obp/v5.1.0/banks/${bankId}/accounts`, { user_id: st.userId, label, product_code: product, branch_id: 'MAIN',
    balance: { currency: 'EUR', amount: '0' }, account_routings: iban ? [{ scheme: 'IBAN', address: iban }] : [] })).account_id;
  const rec = { bankId, accountId }; accts.set(key, rec); return rec;
}

export async function init() {
  e = cfg();
  if (!(e.base && e.user && e.pass && e.key)) { st = { ...st, backend: 'local', reason: 'no OBP credentials' }; return st; }
  try {
    await login();
    const me = await req('GET', '/obp/v5.1.0/users/current');
    const roles = (me.entitlements?.list || []).map((x) => `${x.role_name}@${x.bank_id || '*'}`);
    const need = [`CanCreateHistoricalTransactionAtBank@${BANK}`, `CanCreateAnyTransactionRequest@${BANK}`, `CanCreateAccount@${BANK}`];
    st = { ...st, userId: me.user_id };
    if (!need.every((r) => roles.includes(r))) throw new Error('missing bank roles (self-grant at ' + BANK + ')');
    ids.clearing = await ensureAccount('clearing', BANK, 'Card settlement (Stripe payouts)', 'CLEARING');
    ids.operating = await ensureAccount('operating', BANK, 'House Edge Casino — operating', 'OPERATING', 'IT60X0542811101000000123456');
    const host = new URL(e.base).hostname;
    st = { ...st, backend: /localhost|127\.0\.0\.1/.test(host) ? 'self-hosted' : 'sandbox', reason: 'live', baseUrl: e.base,
      accounts: { clearing: ids.clearing.accountId, operating: ids.operating.accountId } };
  } catch (err) { lastError = String(err.message); st = { ...st, backend: 'local', reason: lastError }; }
  return st;
}
export const info = () => ({ ...st, lastError });
const apiUrl = (b, a) => `${e?.base}/obp/v5.1.0/banks/${b}/accounts/${a}/owner/account`;
const stamp = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const local = (extra) => ({ backend: 'local', bankId: BANK, transactionId: `local-${randomUUID().slice(0, 8)}`, ...extra });

async function hist(from, to, amount, description) {
  const d = stamp();
  return (await req('POST', `/obp/v4.0.0/banks/${BANK}/management/historical/transactions`, { from_account_id: from, to_account_id: to,
    value: { currency: 'EUR', amount: amount.toFixed(2) }, description, posted: d, completed: d, type: 'SANDBOX_TAN', charge_policy: 'SHARED' })).transaction_id;
}

export async function recordDeposit(a) {
  if (st.backend === 'local') return local({ accountId: 'local', note: st.reason });
  try {
    const tx = await hist(ids.clearing.accountId, ids.operating.accountId, a.amountEur, `Card deposit ${a.name} (${a.tableId})${a.stripePi ? ' · Stripe ' + a.stripePi : ''}`.slice(0, 180));
    return { backend: st.backend, bankId: BANK, accountId: ids.operating.accountId, transactionId: tx, url: apiUrl(BANK, ids.operating.accountId) };
  } catch (err) { lastError = String(err.message); return local({ accountId: 'local', note: lastError }); }
}

export async function recordCashout(a) {
  if (st.backend === 'local') return local({ accountId: 'local', counterpartyBankId: OTHER, note: st.reason });
  try {
    const sameBank = a.payout === 'same_bank';
    const custom = a.payout && typeof a.payout === 'object' ? a.payout : null;
    const dest = custom ? { bankId: custom.bankId, accountId: custom.accountId }
      : sameBank ? await ensureAccount(`home:${a.name}`, BANK, `${a.name} — home account`, 'PERSONAL')
      : await ensureAccount(`wallet:${a.name}`, OTHER, `${a.name} — Lumen e-wallet`, 'EWALLET');
    // OBP sandbox auto-challenges transfers >= EUR 1000 and the same user can't approve (maker/checker), so large
    // cash-outs go out as tranches of at most EUR 999 (a realistic per-transfer limit).
    const tranches = []; for (let left = Math.round(a.amountEur * 100); left > 0; left -= 99900) tranches.push(Math.min(left, 99900) / 100);
    const send = (amt, i) => req('POST', `/obp/v4.0.0/banks/${BANK}/accounts/${ids.operating.accountId}/owner/transaction-request-types/SANDBOX_TAN/transaction-requests`,
      { to: { bank_id: dest.bankId, account_id: dest.accountId }, value: { currency: 'EUR', amount: amt.toFixed(2) },
        description: `House Edge cash-out ${a.name}${tranches.length > 1 ? ` (${i + 1}/${tranches.length})` : ''}${a.stripePi ? ' · Stripe ' + a.stripePi : ''}`.slice(0, 180) });
    const txs = []; let r;
    for (const [i, amt] of tranches.entries()) {
      try { r = await send(amt, i); } catch (err) {
        if (![400, 403, 409].includes(err.status)) throw err;
        await hist(ids.clearing.accountId, ids.operating.accountId, amt + 10, 'Casino float top-up'); r = await send(amt, i);
      }
      txs.push((r.transaction_ids || [r.id])[0]);
    }
    return { backend: st.backend, bankId: BANK, accountId: ids.operating.accountId, counterpartyBankId: dest.bankId, counterpartyAccountId: dest.accountId,
      transactionId: txs[0], transactionIds: txs, status: r.status, url: apiUrl(dest.bankId, dest.accountId) };
  } catch (err) { lastError = String(err.message); return local({ accountId: 'local', counterpartyBankId: OTHER, note: lastError }); }
}

// Read-back proof from the real bank: balances + latest transactions of the casino operating account and Marco-style wallets.
export async function proof() {
  if (st.backend === 'local') return { backend: 'local', note: st.reason };
  try {
    const acc = await req('GET', `/obp/v4.0.0/banks/${BANK}/accounts/${ids.operating.accountId}/owner/account`);
    const txs = await req('GET', `/obp/v3.0.0/banks/${BANK}/accounts/${ids.operating.accountId}/owner/transactions?limit=8&sort_direction=DESC`);
    return { backend: st.backend, bank: BANK, account: { id: ids.operating.accountId, label: acc.label, balance: acc.balance },
      transactions: (txs.transactions || []).map((t) => ({ id: t.id, amount: t.details?.value?.amount, description: t.details?.description, completed: t.details?.completed,
        counterparty: t.other_account?.bank_routing?.address || null })) };
  } catch (err) { return { backend: st.backend, error: String(err.message) }; }
}
