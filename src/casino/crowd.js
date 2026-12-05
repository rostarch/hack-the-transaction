import { basicAction } from './strategy.js';
import { CasinoError } from './money.js';

const names = ['giulia', 'luca', 'sofia', 'matteo', 'elena', 'andrea', 'chiara', 'julien',
  'ines', 'hugo', 'nina', 'felix', 'alice', 'paolo', 'marta', 'jan', 'eva', 'pietro',
  'laura', 'leo', 'sara', 'diego', 'francesca', 'tom', 'livia', 'noah'];
const colors = ['#c9a96e', '#81ad9a', '#b08db5', '#d48579', '#88a4cb', '#c4aa8f'];

export class Crowd {
  next = 0;

  constructor(casino, rng) {
    this.casino = casino;
    this.rng = rng;
  }

  fill(table, announce) {
    const seats = table.id === 't1' ? 5 : table.id === 't6' ? 5 : 7;
    for (let seat = 0; seat < seats; seat++) this.join(table, seat, announce);
  }

  join(table, seat, announce = true) {
    const rng = this.rng.child(String(++this.next));
    const name = rng.pick(names) + '_' + rng.int(10, 99);
    const player = this.casino.newPlayer(table, seat, name, rng.pick(colors), 'sim');
    player.sim = {
      rng, unit: rng.pick([10, 15, 20, 25, 30, 40, 50]), mistakeRate: rng.int(5, 15) / 100,
      median: rng.int(1800, 4000), sigma: rng.int(5, 9) / 10,
      tilt: 1, reloads: rng.int(0, 2),
    };
    this.casino.join(table, player, announce);
    this.fund(table, player, rng.int(50, 800));
  }

  fund(table, player, amount) {
    const { sim } = player;
    sim.funding = true;
    void this.casino.fund(table, player, amount * 100).then(() => { sim.funding = false; });
  }

  bet(table) {
    for (const player of table.seats) {
      const sim = player?.sim;
      if (!sim || player.cashoutPending || player.balance < 1000) continue;
      const amount = Math.min(Math.floor(player.balance / 100), Math.round(sim.unit * sim.tilt));
      table.bet(player, amount);
    }
  }

  think(table, turn) {
    const { player } = turn;
    if (player.sim) void this.decide(table, turn);
  }

  async decide(table, turn) {
    const { player, dealerUp, cancel, canSplit, canDouble, handIndex } = turn;
    const { sim } = player;
    const { rng } = sim;
    const delay = rng.next() < 0.06 ? rng.int(6000, 12000) :
      Math.max(300, Math.min(12000, rng.lognormal(sim.median, sim.sigma)));
    if (!await table.clock.sleep(delay, cancel.signal)) return;
    const hand = player.hands[handIndex];
    let action = basicAction(hand, dealerUp, { canSplit, canDouble });
    if (rng.next() < sim.mistakeRate) {
      const candidates = ['hit', 'stand'];
      if (canDouble) candidates.push('double');
      if (canSplit) candidates.push('split');
      action = rng.pick(candidates.filter((candidate) => candidate !== action));
    }
    try {
      table.action(player, action);
    } catch (error) {
      // A late clock wake-up can run after the deadline, before the timeout callback.
      if (!(error instanceof CasinoError) || error.code !== 'not_your_turn') throw error;
    }
  }

  settled(player, net) {
    const sim = player.sim;
    if (!sim) return;
    if (net < 0) sim.tilt = sim.rng.int(15, 30) / 10;
    if (net > 0) sim.tilt = 1 + (sim.tilt - 1) / 2;
  }

  rotate(table) {
    for (const player of table.seats) {
      const sim = player?.sim;
      if (!sim || sim.funding || player.cashoutPending) continue;
      const broke = player.balance < 1000;
      if (broke && sim.reloads > 0) {
        sim.reloads--;
        this.fund(table, player, sim.rng.int(50, 800));
      } else if (broke || sim.rng.next() < 0.008) {
        void this.replace(table, player, broke);
      }
    }
  }

  async replace(table, player, broke) {
    if (player.balance > 0) await this.casino.withdraw(table, player, player.balance, broke ? 'broke' : 'cashout');
    else this.casino.leave(table, player, 'broke');
    if (!table.clock.closed && table.seats[player.seat] === null) this.join(table, player.seat);
  }
}
