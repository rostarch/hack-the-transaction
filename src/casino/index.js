import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import * as payments from '../payments/index.js';
import { GameClock } from './clock.js';
import { Crowd } from './crowd.js';
import { createRng } from './rng.js';
import { Table } from './table.js';
import { CasinoError, euro, toCents } from './money.js';

const tableNames = ['Salon Privé', 'Emerald', 'Monaco', 'Riviera', 'Onyx', 'Velvet'];
const depositCredit = new Set(['succeeded', 'simulated', 'requires_capture']);
const cashoutDebit = new Set(['succeeded', 'simulated', 'held']);

function payoutBankId(payout) {
  if (payout === 'other_bank') return 'lumenneo01';
  return payout?.bankId ?? 'houseedge01';
}

function validateConfig(seed, speed) {
  if (!Number.isSafeInteger(seed)) throw new CasinoError('bad_seed', 'Seed must be an integer');
  if (![1, 10, 50].includes(speed)) throw new CasinoError('bad_speed', 'Speed must be 1, 10, or 50');
}

function payoutValid(payout) {
  return payout === undefined || payout === 'same_bank' || payout === 'other_bank' ||
    (payout && typeof payout.bankId === 'string' && payout.bankId.length > 0 &&
      typeof payout.accountId === 'string' && payout.accountId.length > 0);
}

export class Casino extends EventEmitter {
  seq = 0;

  constructor({ seed = 7, speed = 10, adapter = payments } = {}) {
    super();
    this.payments = adapter;
    this.reset({ seed, speed });
  }

  get speed() { return this.clock.speed; }

  envelope(type, tableId, data) {
    return { seq: ++this.seq, t: Math.floor(this.clock.now()), type, tableId, data };
  }

  publish(type, tableId, data) {
    this.emit('event', this.envelope(type, tableId, data));
  }

  hello() { return this.envelope('hello', null, this.snapshot()); }

  reset({ seed = this.seed, speed = this.speed } = {}) {
    validateConfig(seed, speed);
    this.clock?.close();
    this.payments.reset();
    this.seed = seed;
    const clock = this.clock = new GameClock(speed);
    this.players = new Map();
    this.tokens = new Map();
    this.reserved = new Map();
    this.nextPlayer = 0;
    this.ggr = this.deposits = this.cashouts = this.handsPlayed = 0;
    const rng = createRng(seed);
    const crowd = new Crowd(this, rng.child('crowd'));
    this.tables = tableNames.slice(0, Math.min(6, Math.max(1, Number(process.env.TABLES ?? 4)))).map((name, i) => {
      const id = 't' + (i + 1);
      return new Table({ id, name, clock, rng: rng.child(id), crowd,
        emit: (type, tableId, data) => this.publish(type, tableId, data),
        record: (net) => { this.ggr -= net; this.handsPlayed++; },
      });
    });
    for (const table of this.tables) crowd.fill(table, false);
    this.publish('reset', null, { seed, speed });
    this.publish('snapshot', null, this.snapshot());
    for (const table of this.tables) {
      for (const player of table.seats) if (player) this.announceJoin(table, player);
    }
    queueMicrotask(() => {
      if (clock.closed) return;
      for (const table of this.tables) {
        void table.run().catch((error) => this.emit('tableError', error, table.id));
      }
    });
    return { ok: true, seed, speed };
  }

  setSpeed(speed) {
    validateConfig(this.seed, speed);
    this.clock.setSpeed(speed);
    this.publish('speed', null, { speed });
    return { ok: true, speed };
  }

  close() { this.clock.close(); }

  newPlayer(table, seat, name, avatar, kind) {
    const slug = name.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'guest';
    const baseId = 'p_' + slug;
    let playerId = baseId;
    while (this.players.has(playerId)) playerId = baseId + '_' + ++this.nextPlayer;
    const player = {
      playerId, name, tableId: table.id, seat, avatar, kind, joinedT: Math.floor(this.clock.now()),
      balance: 0, deposited: 0, cashedOut: 0, handsPlayed: 0, hands: [],
    };
    this.players.set(playerId, player);
    return player;
  }

  join(table, player, announce = true) {
    player.active = true;
    table.seats[player.seat] = player;
    if (announce) this.announceJoin(table, player);
  }

  announceJoin(table, player) {
    const { playerId, name, seat, avatar, balance, payout } = player;
    this.publish('player_join', table.id, {
      playerId, name, seat, avatar, balance: euro(balance), payoutBankId: payoutBankId(payout),
    });
  }

  leave(table, player, reason) {
    const { playerId, seat, token } = player;
    player.active = false;
    table.seats[seat] = null;
    if (!player.balance) this.tokens.delete(token);
    this.publish('player_leave', table.id, { playerId, seat, reason });
  }

  async fund(table, player, cents, details = {}, announce = true) {
    const { playerId, name, kind } = player;
    const payment = await this.payments.deposit({
      playerId, name, tableId: table.id, amountEur: euro(cents), ...details,
      ...(kind === 'sim' ? { sim: true } : {}),
    });
    if (table.clock.closed) return payment;
    if (depositCredit.has(payment.status)) {
      player.balance += cents;
      player.deposited += cents;
      this.deposits += cents;
    }
    if (announce) this.publish('payment', table.id, payment);
    return payment;
  }

  async session({ name, depositEur, card, email, tableId = 't1', payout }) {
    if (typeof name !== 'string' || name.trim().length === 0 || name.length > 64 ||
      (card !== undefined && (typeof card !== 'string' || !card.startsWith('pm_'))) ||
      (email !== undefined && (typeof email !== 'string' || email.length > 254)) || !payoutValid(payout)) {
      throw new CasinoError('bad_session', 'Invalid session details');
    }
    const cents = toCents(depositEur);
    const table = this.table(tableId);
    const reserved = this.reserved;
    const seat = table.seats.findIndex((player, index) => !player && !reserved.has(tableId + '/' + index));
    if (seat < 0) throw new CasinoError('table_full', 'This table is full', 409);
    const reservation = tableId + '/' + seat;
    reserved.set(reservation, true);
    const player = this.newPlayer(table, seat, name.trim(), '#c9a96e', 'api');
    player.payout = payout;
    player.email = email;
    try {
      const payment = await this.fund(table, player, cents, { card: card ?? 'pm_card_visa', email }, false);
      if (table.clock.closed) throw new CasinoError('session_reset', 'The game reset while joining', 409);
      const token = player.token = randomUUID();
      this.tokens.set(token, player);
      this.join(table, player);
      this.publish('payment', tableId, payment);
      return { token, playerId: player.playerId, tableId, seat, balance: euro(player.balance), payment };
    } catch (error) {
      if (!table.clock.closed) this.players.delete(player.playerId);
      throw error;
    } finally {
      reserved.delete(reservation);
    }
  }

  table(id) {
    const table = this.tables.find((candidate) => candidate.id === id);
    if (!table) throw new CasinoError('bad_table', 'Unknown table', 404);
    return table;
  }

  player(token, requireSeat = true) {
    const player = this.tokens.get(token);
    if (!player) throw new CasinoError('unauthorized', 'A valid Bearer token is required', 401);
    if (requireSeat && !player.active) throw new CasinoError('not_seated', 'The player has left the table', 409);
    if (player.cashoutPending) throw new CasinoError('cashout_pending', 'Cashout is in progress', 409);
    return player;
  }

  bet(token, { amount }) {
    const player = this.player(token);
    return this.table(player.tableId).bet(player, amount);
  }

  action(token, { action }) {
    const player = this.player(token);
    return this.table(player.tableId).action(player, action);
  }

  cashout(token, { amountEur } = {}) {
    const player = this.player(token, false);
    const table = this.table(player.tableId);
    if (player.active && player.hands.length && table.phase !== 'pause') {
      throw new CasinoError('round_in_progress', 'Cashout is available after the wager settles', 409);
    }
    const cents = amountEur === undefined ? player.balance : toCents(amountEur);
    if (player.balance < cents) throw new CasinoError('insufficient', 'Insufficient balance', 402);
    if (!cents) {
      this.leave(table, player, 'cashout');
      return { ok: true, balance: 0, payment: null };
    }
    return this.withdraw(table, player, cents);
  }

  async withdraw(table, player, cents, reason = 'cashout') {
    const { playerId, name, payout, kind } = player;
    player.cashoutPending = true;
    try {
      const decision = this.holdPolicy?.(player);
      const payment = await this.payments.cashout({
        playerId, name, tableId: table.id, amountEur: euro(cents), payout,
        ...(decision ? { hold: decision } : {}),
        ...(kind === 'sim' ? { sim: true } : {}),
      });
      const ok = cashoutDebit.has(payment.status);
      if (ok) {
        player.balance -= cents;
        player.cashedOut += cents;
      }
      if (!table.clock.closed) {
        if (ok) {
          this.cashouts += cents;
          if (player.active) this.leave(table, player, reason);
          else if (!player.balance) this.tokens.delete(player.token);
        }
        this.publish('payment', table.id, payment);
      }
      if (payment.status === 'held' && decision) {
        try {
          await this.payments.flag?.({ email: player.email, reason: decision.reason });
        } catch {
          // A flagging failure must not undo an accepted hold.
        }
        if (!table.clock.closed) {
          this.publish('hold', table.id, {
            playerId, name, tableId: table.id, amountEur: euro(cents), ...decision, payment,
          });
        }
      }
      return { ok, balance: euro(player.balance), payment };
    } finally {
      player.cashoutPending = false;
    }
  }

  truth() {
    return { players: [...this.players.values()].filter((player) => player.active)
      .map(({ playerId, name, kind }) => ({ playerId, name, kind })) };
  }

  snapshot() {
    const players = [...this.players.values()].filter((player) => player.active).map((player) => ({
      playerId: player.playerId, name: player.name, tableId: player.tableId, seat: player.seat,
      balance: euro(player.balance), deposited: euro(player.deposited), cashedOut: euro(player.cashedOut),
      handsPlayed: player.handsPlayed, avatar: player.avatar, joinedT: player.joinedT,
      payoutBankId: payoutBankId(player.payout),
    }));
    return {
      seed: this.seed, speed: this.speed, t: Math.floor(this.clock.now()),
      tables: this.tables.map((table) => table.snapshot()), players,
      ...(this.suspicion ? { suspicion: this.suspicion() } : {}),
      totals: { ggr: euro(this.ggr), deposits: euro(this.deposits), cashouts: euro(this.cashouts),
        handsPlayed: this.handsPlayed, activePlayers: players.length },
    };
  }
}
