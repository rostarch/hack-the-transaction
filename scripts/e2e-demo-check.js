import { spawn } from 'node:child_process';
import { existsSync, readFileSync, appendFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
await import('../src/env.js');

const marcoId = 'p_marco_92';
const marcoEmail = 'marco92.play@gmail.com';
const deadline = new AbortController();
const children = [];
let failures = 0;

function requireCheck(condition, message) {
  if (!condition) throw new Error(message);
}

async function check(label, run) {
  note("e2e", `check: ${label}`);
  try {
    const detail = await run();
    console.log(`PASS ${label}${detail ? ' — ' + detail : ''}`);
  } catch (error) {
    failures++;
    console.error(`FAIL ${label} — ${error.message}`);
  }
}

let LOG = '';
const note = (tag, text) => { if (LOG) appendFileSync(LOG, String(text).split('\n').filter(Boolean).map((l) => `${new Date().toTimeString().slice(0, 8)} [${tag}] ${l}\n`).join('')); };
function launch(args, env, readyLine) {
  const child = spawn(process.execPath, args, {
    env,
    stdio: ['ignore', readyLine || LOG ? 'pipe' : 'ignore', readyLine || LOG ? 'pipe' : 'ignore'],
  });
  const tag = args[0].includes('marco') ? 'marco' : 'server';
  child.stdout?.on('data', (c) => note(tag, c)); child.stderr?.on('data', (c) => note(tag + '!', c));
  const state = { child, ready: false, stopped: false, code: null };
  children.push(state);
  child.once('error', () => { state.stopped = true; });
  child.once('exit', (code) => {
    state.code = code;
    state.stopped = true;
  });
  if (readyLine) {
    let output = '';
    child.stdout.on('data', (chunk) => {
      if (state.ready) return;
      output += chunk;
      state.ready = output.includes(readyLine);
    });
    child.stderr.on('data', (chunk) => {
      state.listenError ??= /listen (EPERM|EACCES|EADDRINUSE)\b/.exec(chunk.toString())?.[1];
    });
  }
  return state;
}

function requestSignal(ms) {
  return AbortSignal.any([deadline.signal, AbortSignal.timeout(ms)]);
}

async function json(url, options = {}, ms = 15000) {
  const target = new URL(url);
  const label = `${options.method ?? 'GET'} ${target.pathname}`;
  try {
    const response = await fetch(url, { ...options, redirect: 'error', signal: requestSignal(ms) });
    if (!response.ok) return { status: response.status };
    return { status: response.status, data: await response.json() };
  } catch {
    throw new Error(`${label} did not return JSON${deadline.signal.aborted ? ' before shutdown' : ''}`);
  }
}

async function getJson(url, options, timeout) {
  const result = await json(url, options, timeout);
  requireCheck(result.data != null, `${new URL(url).pathname} returned HTTP ${result.status}`);
  return result.data;
}

function post(body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return { method: 'POST', headers, body: JSON.stringify(body) };
}

function sandboxEnv() {
  const env = { ...process.env };
  // Match the payment adapter's config precedence and validate before spawning it.
  if (env.OBP_ENV_FILE && existsSync(env.OBP_ENV_FILE)) {
    const configKeys = new Set(['OBP_BASE_URL', 'OBP_USERNAME', 'OBP_PASSWORD', 'OBP_CONSUMER_KEY', 'STRIPE_SECRET_KEY']);
    for (const line of readFileSync(env.OBP_ENV_FILE, 'utf8').split('\n')) {
      const match = line.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/);
      if (match && configKeys.has(match[1]) && !env[match[1]]) env[match[1]] = match[2];
    }
  }
  env.HE_NO_DOTENV = '1';
  delete env.OBP_ENV_FILE;
  requireCheck(!env.STRIPE_SECRET_KEY || env.STRIPE_SECRET_KEY.startsWith('sk_test_'),
    'Stripe requires an sk_test_ key');
  if (env.OBP_BASE_URL) {
    let target;
    try { target = new URL(env.OBP_BASE_URL); } catch { throw new Error('Invalid OBP sandbox URL'); }
    const sandbox = target.origin === 'https://apisandbox.openbankproject.com';
    const local = ['http:', 'https:'].includes(target.protocol) &&
      ['localhost', '127.0.0.1'].includes(target.hostname);
    requireCheck((sandbox || local) && !target.username && !target.password, 'OBP requires a sandbox URL');
  }
  return env;
}

async function waitForSettle(base, tableId) {
  const response = await fetch(base + '/api/stream', { signal: requestSignal(10000) });
  requireCheck(response.ok && response.body, 'Could not open the settle stream');
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const frame = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (!frame.startsWith('data: ')) continue;
      const event = JSON.parse(frame.slice(6));
      if (event.type === 'settle' && event.tableId === tableId) return;
    }
  }
  throw new Error('Stream closed before the probe table settled');
}

async function run() {
  const { values } = parseArgs({ options: {
    port: { type: 'string', default: '3990' },
    hands: { type: 'string', default: '70' },
    log: { type: 'string', default: '' },
  } });
  LOG = values.log;
  const port = Number(values.port);
  const hands = Number(values.hands);
  requireCheck(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid --port');
  requireCheck(Number.isSafeInteger(hands) && hands > 0, 'Invalid --hands');

  const env = { ...sandboxEnv(), PORT: String(port), SPEED: '50' };
  const base = `http://127.0.0.1:${port}`;
  const api = (path, options, timeout) => getJson(base + path, options, timeout);
  const server = launch(['src/server.js'], env, `House Edge on http://localhost:${port}/table`);
  while (!server.ready) {
    requireCheck(!server.stopped, 'Server exited before listening' +
      (server.listenError ? ` (${server.listenError} on port ${port})` : ''));
    await delay(50, null, { signal: deadline.signal });
  }
  const state = await api('/api/state');
  requireCheck(state.speed === 50, 'Server did not start at speed 50');
  const bot = launch(['bots/marco.js', '--url', base, '--hands', String(hands)], env);

  let observedHold = false;
  let crowdMax = 0;
  let payments;
  while (!bot.stopped) {
    requireCheck(!server.stopped, 'Server exited while Marco was playing');
    const suspicion = await api('/api/suspicion');
    payments = await api('/admin/payments');
    const hasCashout = [...payments.key, ...payments.recent].some(
      (row) => row.playerId === marcoId && row.kind === 'cashout',
    );
    const m = suspicion.players[marcoId];
    if (Date.now() - (run.last || 0) > 5000) { run.last = Date.now(); note('e2e', `marco ${m?.level ?? '-'} score ${m?.score ?? '-'} hands ${m?.hands ?? '-'} cashout ${hasCashout}`); }
    observedHold ||= suspicion.players[marcoId]?.level === 'hold' && !hasCashout;
    for (const [id, report] of Object.entries(suspicion.players)) {
      if (id !== marcoId) crowdMax = Math.max(crowdMax, report.score, ...report.history);
    }
    await delay(25, null, { signal: deadline.signal });
  }
  await check('Marco process', () => requireCheck(bot.code === 0, `Bot exited with code ${bot.code}`));
  await check('Marco reached hold before cash-out', () => requireCheck(observedHold, 'No pre-cash-out hold observed in /api/suspicion'));
  await check('Crowd score below 70', () => {
    requireCheck(crowdMax < 70, `max ${crowdMax}`);
    return `max ${crowdMax}`;
  });

  payments = await api('/admin/payments');
  const cashout = payments.key.find((row) => row.playerId === marcoId && row.kind === 'cashout');
  await check('Marco cash-out is held', () => requireCheck(cashout?.status === 'held',
    `/admin/payments key[] status: ${cashout?.status ?? 'missing'}`));

  if (cashout?.status === 'held') {
    // Marco can exit on player_leave while the server is still updating Radar.
    await check('Marco hold event published', async () => {
      const end = Date.now() + 45000;
      while (Date.now() < end) {
        const { holds } = await api('/api/suspicion');
        if (holds.some((hold) => hold.payment?.id === cashout.id)) return;
        await delay(100, null, { signal: deadline.signal });
      }
      throw new Error('Timed out waiting for the held payment event');
    });
  }

  if (!env.STRIPE_SECRET_KEY) {
    console.log('SKIP Stripe PaymentIntent and Radar checks — no Stripe test key');
  } else {
    const stripe = (path) => getJson('https://api.stripe.com/v1' + path,
      { headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } });
    await check('Stripe PaymentIntent is held for manual capture', async () => {
      const id = cashout?.stripe?.paymentIntentId;
      requireCheck(id, 'Missing PaymentIntent ID');
      const intent = await stripe('/payment_intents/' + encodeURIComponent(id));
      requireCheck(intent.status === 'requires_capture' && intent.capture_method === 'manual' &&
        intent.description?.startsWith('Held by House Edge'), 'Unexpected PaymentIntent status, capture method, or description');
      return `${intent.id} ${intent.status} €${intent.amount / 100}`;
    });
    await check('Stripe Radar lists Marco’s email', async () => {
      const lists = await stripe('/radar/value_lists?limit=100');
      const list = lists.data.find((item) => item.alias === 'house_edge_flagged');
      requireCheck(list, 'Missing house_edge_flagged value list');
      const params = new URLSearchParams({ value_list: list.id, value: marcoEmail, limit: '100' });
      const items = await stripe('/radar/value_list_items?' + params);
      const item = items.data.find((i) => i.value === marcoEmail);
      requireCheck(item, 'Marco’s email is absent from the Radar list');
      return `${list.id} / ${item.id}`;
    });
  }

  const obp = await api('/admin/obp');
  if (obp.backend !== 'sandbox') {
    console.log(`SKIP OBP sandbox checks — backend ${obp.backend}`);
  } else {
    await check('OBP recorded Marco’s deposit', async () => {
      const deposit = payments.key.find((row) => row.playerId === marcoId && row.kind === 'deposit');
      requireCheck(deposit?.obp?.backend === 'sandbox' && deposit.obp.transactionId,
        'Missing sandbox deposit transaction ID');
      const proof = await api('/admin/obp/proof', undefined, 25000);
      requireCheck(proof.transactions?.some((tx) => tx.description?.includes('marco_92')),
        'OBP proof did not show a transaction for marco_92');
      return `${deposit.obp.bankId} tx ${deposit.obp.transactionId}`;
    });
    await check('OBP cross-bank evidence', () => {
      if (payments.recent.some((row) => row.kind === 'cashout' &&
        row.obp?.counterpartyBankId === 'lumenneo01')) return 'recent payment to lumenneo01';
      requireCheck(cashout?.status === 'held' && cashout.obp === null, 'No cross-bank payment or transfer suppression evidence');
      return 'Marco’s held transfer was not sent';
    });
    await check('OBP probe cash-out to lumenneo01', async () => {
      const probe = await api('/api/session', post({ name: 'e2e_probe', depositEur: 20, payout: 'other_bank' }), 45000);
      await waitForSettle(base, probe.tableId);
      const result = await api('/api/cashout', post({}, probe.token), 45000);
      const transfer = result.payment?.obp;
      requireCheck(result.ok && ['succeeded', 'simulated'].includes(result.payment.status) &&
        transfer?.backend === 'sandbox' && transfer.counterpartyBankId === 'lumenneo01' &&
        transfer.transactionIds?.length > 0 && transfer.transactionIds.every((id) => typeof id === 'string' && id.length),
      'Probe cash-out did not return sandbox transaction IDs for lumenneo01');
      return `lumenneo01 tx ${transfer.transactionIds.join(', ')}`;
    });
  }

  await check('Marco journey contains ordered deposit, signals, level hold and hold', async () => {
    const { steps } = await api('/api/journey/' + marcoId);
    requireCheck(steps.every((step, index) => Number.isFinite(step.t) && (!index || step.t >= steps[index - 1].t)),
      'Journey timestamps are out of order');
    const deposit = steps.findIndex((step) => step.kind === 'deposit');
    const level = steps.findIndex((step) => step.kind === 'level' && step.level === 'hold');
    const hold = steps.findIndex((step) => step.kind === 'hold');
    const signals = steps.slice(deposit + 1, hold).filter((step) => step.kind === 'signal').length;
    requireCheck(deposit >= 0 && level > deposit && hold > level && signals >= 3, 'Missing or out-of-order journey milestones');
    return `${signals} signals`;
  });

  await check('Scale grade improves after all suggestions', async () => {
    const before = await api('/api/scale/run', post({}));
    const { after } = await api('/api/scale/apply', post({ suggestionId: 'all' }));
    requireCheck(/^[A-F]$/.test(before.grade) && /^[A-F]$/.test(after?.grade) && after.grade < before.grade,
      `Expected a better grade after applying suggestions (${before.grade} → ${after?.grade})`);
    return `${before.grade} → ${after.grade}`;
  });
}

const LIMIT_MS = Number(process.env.E2E_TIMEOUT_MS || 480000);
const timer = setTimeout(() => deadline.abort(new Error(`${LIMIT_MS / 60000}-minute timeout`)), LIMIT_MS);
process.once('SIGINT', () => deadline.abort(new Error('Interrupted')));
process.once('SIGTERM', () => deadline.abort(new Error('Terminated')));
try {
  await run();
} catch (error) {
  failures++;
  console.error(`FAIL Demo check — ${deadline.signal.reason?.message ?? error.message}`);
} finally {
  clearTimeout(timer);
  for (const { child, stopped } of children) {
    if (!stopped) child.kill('SIGKILL');
  }
  process.exitCode = failures || deadline.signal.aborted ? 1 : 0;
}
