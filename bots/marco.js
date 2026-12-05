import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  betAmount, decideAction, decksRemaining, hiLoValue, sampleThinkMs, trueCount,
} from './marco-core.js';
import { rankValue } from './strategy.js';

const name = 'marco_92';
const depositEur = 2500;
const depositCents = depositEur * 100;
const cashoutTargetCents = depositCents * 18 / 10;
const shoeSize = 312;
const requestTimeoutMs = 10000;
const speeds = [1, 10, 50];

function readOptions() {
  const { values } = parseArgs({
    options: {
      url: { type: 'string', default: process.env.HOUSE_EDGE_URL || 'http://localhost:3000' },
      table: { type: 'string', default: 't1' },
      hands: { type: 'string', default: '400' },
      'brain-port': { type: 'string', default: '3100' },
    },
  });
  const url = new URL(values.url);
  const hands = Number(values.hands);
  const port = Number(values['brain-port']);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Use an HTTP(S) URL without credentials');
  }
  if (!/^t[1-6]$/.test(values.table)) throw new Error('Table must be t1 through t6');
  if (!Number.isSafeInteger(hands) || hands < 1) throw new Error('Hands must be a positive integer');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid brain port');
  return { url, tableId: values.table, hands, port };
}

async function* readEvents(body) {
  let buffer = '';
  let data = [];
  let size = 0;
  let oversized = false;
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, end).replace(/\r$/, '');
      buffer = buffer.slice(end + 1);
      if (!line) {
        const payload = data.join('\n');
        data = [];
        size = 0;
        oversized = false;
        if (!payload) continue;
        try {
          const event = JSON.parse(payload);
          if (event && typeof event.type === 'string' && event.data &&
              typeof event.data === 'object' && !Array.isArray(event.data)) yield event;
        } catch (error) {
          if (!(error instanceof SyntaxError)) throw error;
        }
      } else if (line.startsWith('data:') && !oversized) {
        size += line.length;
        oversized = size > 1024 * 1024;
        if (oversized) data = [];
        else data.push(line.slice(5).replace(/^ /, ''));
      }
    }
    if (buffer.length > 1024 * 1024) {
      buffer = '';
      data = [];
      oversized = true;
    }
  }
}

function toCents(euros) {
  if (typeof euros !== 'number' || !Number.isFinite(euros)) return null;
  const cents = Math.round(euros * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function signed(value) {
  return value >= 0 ? `+${value}` : String(value);
}

async function run({ url, tableId, hands, port }) {
  const stop = new AbortController();
  let connection = new AbortController();
  let session = new AbortController();
  let token;
  let playerId;
  let speed = 1;
  let currentSeed;
  let latestTime;
  let shoeId;
  let remaining = shoeSize;
  let roundId;
  let lastBetRound;
  let lastSettledRound;
  let pending;
  let joining;
  let cashingOut = false;
  let finished = false;
  let balanceCents = 0;
  const brain = {
    name, runningCount: 0, lastBet: null, lastAction: null, lastIndexPlay: null,
    handsPlayed: 0, thinkMsRecent: [],
  };

  const count = () => trueCount(brain.runningCount, remaining);
  const brainServer = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method !== 'GET' || req.url !== '/brain') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    }).end(JSON.stringify({
      ...brain, trueCount: count(), decksRemaining: decksRemaining(remaining),
      balance: balanceCents / 100,
    }));
  });

  function shutdown() {
    stop.abort();
    brainServer.close();
  }

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  function cancelDecision() {
    pending?.abort();
    pending = undefined;
  }

  function newSession() {
    session.abort();
    session = new AbortController();
    cancelDecision();
    token = playerId = roundId = lastBetRound = lastSettledRound = shoeId = undefined;
    cashingOut = false;
    finished = false;
    joining = undefined;
    remaining = shoeSize;
    balanceCents = 0;
    Object.assign(brain, {
      runningCount: 0, lastBet: null, lastAction: null, lastIndexPlay: null,
      handsPlayed: 0, thinkMsRecent: [],
    });
  }

  async function post(route, body, signal, bearer) {
    const headers = { 'Content-Type': 'application/json' };
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    const res = await fetch(new URL(`/api/${route}`, url), {
      method: 'POST', headers, body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(requestTimeoutMs)]),
    });
    if (!res.ok) {
      await res.body?.cancel();
      return { status: res.status };
    }
    return { status: res.status, data: await res.json() };
  }

  function join() {
    if (token || joining || finished) return;
    const generation = session;
    const signal = AbortSignal.any([stop.signal, generation.signal]);
    joining = (async () => {
      let delay = 250;
      while (!signal.aborted) {
        try {
          const result = await post('session', {
            name, depositEur, card: 'pm_card_visa', email: 'marco92.play@gmail.com',
            tableId, payout: 'other_bank',
          }, signal);
          if (signal.aborted) return;
          const data = result.data;
          if (typeof data?.token === 'string' && data.token &&
              typeof data.playerId === 'string' && data.tableId === tableId) {
            token = data.token;
            playerId = data.playerId;
            balanceCents = toCents(data.balance) ?? 0;
            return;
          }
          if (result.status !== 409) {
            console.error(`Session creation failed (HTTP ${result.status})`);
            process.exitCode = 1;
            shutdown();
            return;
          }
        } catch (error) {
          if (signal.aborted) return;
          // The API has no idempotency key. A refused connection sent no deposit.
          if (error.cause?.code !== 'ECONNREFUSED') {
            console.error('Session creation could not be confirmed');
            process.exitCode = 1;
            shutdown();
            return;
          }
        }
        await sleep(delay, undefined, { signal });
        delay = Math.min(delay * 2, 5000);
      }
    })().catch(() => {
      if (!signal.aborted) {
        console.error('Session creation stopped unexpectedly');
        process.exitCode = 1;
        shutdown();
      }
    });
  }

  function shouldCashOut() {
    return brain.handsPlayed >= hands || balanceCents >= cashoutTargetCents;
  }

  function cashOut() {
    if (cashingOut || !token) return;
    cancelDecision();
    cashingOut = true;
    const signal = AbortSignal.any([stop.signal, session.signal]);
    void (async () => {
      try {
        const result = await post('cashout', {}, signal, token);
        if (signal.aborted) return;
        if (!result.data?.ok) throw new Error('cashout rejected');
        balanceCents = toCents(result.data.balance) ?? 0;
        console.log('Marco cashed out');
        finished = true;
        token = playerId = undefined;
        // the session is over: leave cleanly so scripted runs (e2e, CI) see the bot exit
        setTimeout(shutdown, 1500).unref?.();
      } catch {
        if (!signal.aborted) {
          console.error('Cashout could not be confirmed');
          process.exitCode = 1;
          shutdown();
        }
      }
    })();
  }

  function thinkThen(route, body, onSuccess) {
    cancelDecision();
    const decision = new AbortController();
    pending = decision;
    const signal = AbortSignal.any([stop.signal, connection.signal, session.signal]);
    const thinkSignal = AbortSignal.any([signal, decision.signal]);
    const bearer = token;
    const thinkMs = sampleThinkMs();
    void (async () => {
      try {
        await sleep(thinkMs / speed, undefined, { signal: thinkSignal });
        if (thinkSignal.aborted) return;
        const result = await post(route, body, signal, bearer);
        if (signal.aborted || !result.data?.ok) return;
        brain.thinkMsRecent.push(thinkMs);
        if (brain.thinkMsRecent.length > 32) brain.thinkMsRecent.shift();
        onSuccess(result.data);
      } catch {
        if (!thinkSignal.aborted) console.error(`Marco could not confirm ${route}`);
      } finally {
        if (pending === decision) pending = undefined;
      }
    })();
  }

  function snapshot(data) {
    if ((currentSeed !== undefined && data.seed !== undefined && currentSeed !== data.seed) ||
        (Number.isFinite(data.t) && data.t < latestTime)) newSession();
    currentSeed = data.seed ?? currentSeed;
    latestTime = data.t ?? latestTime;
    const table = Array.isArray(data.tables) && data.tables.find(item => item?.id === tableId);
    if (table && !finished) {
      if (typeof table.shoe?.shoeId === 'string' && table.shoe.shoeId !== shoeId) {
        brain.runningCount = 0;
        shoeId = table.shoe.shoeId;
      }
      if (Number.isInteger(table.shoe?.remaining) && table.shoe.remaining >= 0) {
        remaining = table.shoe.remaining;
      }
      if (typeof table.roundId === 'string') roundId = table.roundId;
    }
    if (!token && !joining) join();
    if (token && Array.isArray(data.players)) {
      const me = data.players.find(player => player?.playerId === playerId);
      if (me) {
        balanceCents = toCents(me.balance) ?? balanceCents;
        if (Number.isSafeInteger(me.handsPlayed) && me.handsPlayed >= 0) {
          brain.handsPlayed = Math.max(brain.handsPlayed, me.handsPlayed);
        }
      }
    }
  }

  function settle(data) {
    if (data.roundId !== roundId || data.roundId === lastSettledRound ||
        !Array.isArray(data.results)) return;
    const results = data.results.filter(result => result?.playerId === playerId &&
      toCents(result.net) !== null && result.balance >= 0 &&
      toCents(result.balance) !== null && Number.isSafeInteger(result.bet) && result.bet > 0);
    if (!results.length) return;
    lastSettledRound = data.roundId;
    brain.handsPlayed += results.length;
    balanceCents = toCents(results.at(-1).balance);
    const wager = results.reduce((sum, result) => sum + result.bet, 0);
    const net = results.reduce((sum, result) => sum + toCents(result.net), 0);
    const outcome = net > 0 ? 'win' : net < 0 ? 'loss' : 'push';
    console.log(`hand ${brain.handsPlayed} TC ${signed(Math.floor(count()))} bet ${wager} → ${outcome} ${signed(net / 100)} | bal ${balanceCents / 100}`);
    if (shouldCashOut()) cashOut();
  }

  function eventReceived({ type, tableId: eventTable, data, t }) {
    if (['hello', 'snapshot', 'speed', 'reset'].includes(type) && speeds.includes(data.speed)) {
      speed = data.speed;
    }
    if (type === 'hello' || type === 'snapshot') {
      snapshot(data);
      return;
    }
    if (Number.isFinite(t)) latestTime = t;
    if (type === 'reset') {
      newSession();
      currentSeed = data.seed;
      join();
      return;
    }
    if (eventTable !== tableId || finished) return;

    if (type === 'shuffle' && typeof data.shoeId === 'string') {
      shoeId = data.shoeId;
      brain.runningCount = 0;
      // The contract burns one hidden card after shuffling.
      remaining = shoeSize - 1;
    } else if (type === 'card') {
      if (data.faceUp === true) brain.runningCount += hiLoValue(data.card);
      if (Number.isInteger(data.shoe?.remaining) && data.shoe.remaining >= 0) {
        remaining = data.shoe.remaining;
      }
    } else if (type === 'hole_reveal') {
      brain.runningCount += hiLoValue(data.card);
    } else if (type === 'round_start' && typeof data.roundId === 'string') {
      if (roundId === data.roundId && lastBetRound === data.roundId) return;
      cancelDecision();
      roundId = data.roundId;
      if (!token || cashingOut || lastBetRound === roundId) return;
      if (shouldCashOut()) {
        cashOut();
        return;
      }
      const amount = betAmount(count());
      if (amount * 100 > balanceCents) return;
      lastBetRound = roundId;
      thinkThen('bet', { amount }, response => {
        if (response.roundId !== roundId || response.roundId === lastSettledRound) return;
        balanceCents = toCents(response.balance) ?? balanceCents;
        brain.lastBet = amount;
      });
    } else if (token && !cashingOut && type === 'turn' && data.playerId === playerId &&
        data.roundId === roundId && Number.isInteger(data.total) && rankValue(data.dealerUp) !== null &&
        ['soft', 'pair', 'canDouble', 'canSplit'].every(key => typeof data[key] === 'boolean')) {
      const { action, indexPlay } = decideAction(data, count());
      thinkThen('action', { action }, () => {
        brain.lastAction = action;
        brain.lastIndexPlay = indexPlay;
      });
    } else if (token && type === 'settle' && data.roundId === roundId) {
      cancelDecision();
      settle(data);
    } else if (token && !cashingOut && type === 'player_leave' && data.playerId === playerId) {
      cancelDecision();
      token = playerId = undefined;
      // A server-side reset may announce departures before its reset event.
      if (data.reason === 'broke' || data.reason === 'cashout') finished = true;
    }
  }

  try {
    await new Promise((resolve, reject) => {
      brainServer.once('error', reject);
      brainServer.listen(port, resolve);
    });
    let delay = 250;
    while (!stop.signal.aborted) {
      connection = new AbortController();
      try {
        const signal = AbortSignal.any([stop.signal, connection.signal]);
        const connectTimeout = setTimeout(() => connection.abort(), requestTimeoutMs);
        let response;
        try {
          response = await fetch(new URL('/api/stream', url), {
            headers: { Accept: 'text/event-stream' }, signal,
          });
        } finally {
          clearTimeout(connectTimeout);
        }
        if (response.ok && response.body) {
          for await (const event of readEvents(response.body)) {
            eventReceived(event);
            delay = 250;
          }
        }
      } catch {
        // Reconnect on stream or transport errors. The next hello anchors shoe depth.
      } finally {
        connection.abort();
        cancelDecision();
      }
      if (!stop.signal.aborted) {
        await sleep(delay, undefined, { signal: stop.signal });
        delay = Math.min(delay * 2, 5000);
      }
    }
  } catch (error) {
    if (!stop.signal.aborted) throw error;
  } finally {
    shutdown();
    process.removeListener('SIGINT', shutdown);
    process.removeListener('SIGTERM', shutdown);
  }
}

try {
  await run(readOptions());
} catch (error) {
  console.error(error.code ? `Marco stopped (${error.code})` : error.message);
  process.exitCode = 1;
}
